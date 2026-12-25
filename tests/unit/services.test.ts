import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { afterAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { createLibsqlDb, resolveDriver, sqliteFilePath, type Db } from "@/db";
import { agencies, portalLinks, projects, uploads } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import {
  authenticate,
  createAccount,
  createSession,
  deleteSession,
  getSessionUser,
  SESSION_TTL_MS,
  updateAgencyProfile,
} from "@/lib/services/accounts";
import { ServiceError } from "@/lib/services/errors";
import {
  approveMilestone,
  confirmItem,
  findUpload,
  requestRevision,
  resolvePortal,
  submitTextItem,
  uploadItemFile,
} from "@/lib/services/portal";
import {
  addChecklistItem,
  addInvoice,
  addMilestone,
  archiveProject,
  countActivePortals,
  createProject,
  deleteChecklistItem,
  duplicateProject,
  getProjectBundle,
  listProjectOverviews,
  reissuePortalLink,
  reopenChecklistItem,
  restoreProject,
  revokePortalLink,
  saveMilestoneDeliverable,
  setPortalExpiry,
  updateInvoice,
} from "@/lib/services/projects";
import {
  LocalFileStorage,
  MAX_PROJECT_UPLOAD_BYTES,
  MAX_PROJECT_UPLOADS,
  MAX_UPLOAD_BYTES,
  MAX_UPLOADS_PER_ITEM,
  sanitizeFileName,
} from "@/lib/storage";
import { DAY, MemoryStorage, newAccount, setup } from "./helpers";

const rejectsWith = async (promise: Promise<unknown>, code: string) => {
  await expect(promise).rejects.toBeInstanceOf(ServiceError);
  await expect(promise).rejects.toMatchObject({ code });
};

const webProject = { projectName: "Acme website", templateKey: "web", locale: "en" as const, clientName: "Acme Inc." };

describe("database driver selection", () => {
  it("defaults to better-sqlite3 for file URLs and no config", () => {
    expect(resolveDriver({})).toBe("better-sqlite3");
    expect(resolveDriver({ DATABASE_URL: "file:./.data/app.db" })).toBe("better-sqlite3");
  });

  it("infers libSQL from a remote URL", () => {
    expect(resolveDriver({ DATABASE_URL: "libsql://clientport.turso.io", DATABASE_AUTH_TOKEN: "token" })).toBe("libsql");
    expect(resolveDriver({ DATABASE_URL: "https://clientport.turso.io", DATABASE_AUTH_TOKEN: "token" })).toBe("libsql");
  });

  it("honours an explicit driver and rejects unknown ones", () => {
    expect(resolveDriver({ DB_DRIVER: "d1" })).toBe("d1");
    expect(resolveDriver({ DB_DRIVER: "libsql", DATABASE_URL: "file:./local.db" })).toBe("libsql");
    expect(() => resolveDriver({ DB_DRIVER: "postgres" })).toThrow(/Unknown DB_DRIVER/);
  });

  it("keeps :memory: as is and resolves file paths", () => {
    expect(sqliteFilePath(":memory:")).toBe(":memory:");
    expect(sqliteFilePath("file:./x.db")).toMatch(/x\.db$/);
  });
});

describe("libSQL driver", () => {
  const dir = mkdtempSync(join(tmpdir(), "clientport-libsql-"));
  afterAll(() => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // libSQL's native client keeps the file handle open on Windows until the process exits.
      // The directory is in the OS temp folder, so leaving it behind is harmless.
    }
  });

  it("runs the same migrations and service code as better-sqlite3", async () => {
    const env = { DB_DRIVER: "libsql", DATABASE_URL: `file:${join(dir, "test.db").replace(/\\/g, "/")}` };
    const { runMigrations } = await import("@/db/migrate");
    await runMigrations(env);
    const db = await createLibsqlDb(env.DATABASE_URL);
    onTestFinished(() => (db as unknown as { $client: { close(): void } }).$client.close());

    const { agency } = await createAccount(db, { agencyName: "Turso Studio", name: "A", email: "libsql@example.com", password: "long enough" });
    const { project, link } = await createProject(db, agency, webProject);
    const access = await resolvePortal(db, link.token);
    expect(access.ok && access.project.id).toBe(project.id);
    expect((await getProjectBundle(db, agency.id, project.id)).checklist).toHaveLength(5);
    await rejectsWith(createProject(db, agency, { ...webProject, projectName: "Second" }), "planLimit");
  });
});

describe("accounts and sessions", () => {
  it("hashes passwords with a per-password salt", async () => {
    const [first, second] = await Promise.all([hashPassword("hunter2hunter2"), hashPassword("hunter2hunter2")]);
    expect(first).not.toBe(second);
    expect(await verifyPassword("hunter2hunter2", first)).toBe(true);
    expect(await verifyPassword("wrong", first)).toBe(false);
    expect(await verifyPassword("hunter2hunter2", "not-a-hash")).toBe(false);
  });

  it("creates an agency on the free plan with a normalised email", async () => {
    const { db } = await setup();
    const { agency, user } = await createAccount(db, { agencyName: " North Studio ", name: "Dana", email: " Dana@North.Studio ", password: "long enough" });
    expect(agency).toMatchObject({ name: "North Studio", planTier: "free" });
    expect(user.email).toBe("dana@north.studio");
    expect(user.passwordHash).not.toContain("long enough");
  });

  it("rejects duplicate emails, bad emails and short passwords", async () => {
    const { db, user } = await setup();
    const base = { agencyName: "X", name: "Y", password: "long enough" };
    await rejectsWith(createAccount(db, { ...base, email: user.email.toUpperCase() }), "emailTaken");
    await rejectsWith(createAccount(db, { ...base, email: "not-an-email" }), "invalidEmail");
    await rejectsWith(createAccount(db, { ...base, email: "ok@example.com", password: "short" }), "weakPassword");
  });

  it("authenticates with the right password and gives the same error for unknown users", async () => {
    const { db, user } = await setup();
    expect((await authenticate(db, user.email, "correct horse battery")).id).toBe(user.id);
    await rejectsWith(authenticate(db, user.email, "wrong password"), "invalidCredentials");
    await rejectsWith(authenticate(db, "nobody@example.com", "correct horse battery"), "invalidCredentials");
  });

  it("resolves a session token to the user and agency until it expires or is deleted", async () => {
    const { db, user, agency } = await setup();
    const now = new Date("2026-06-15T00:00:00Z");
    const { token } = await createSession(db, user.id, now);
    expect(await getSessionUser(db, token, now)).toMatchObject({ user: { id: user.id }, agency: { id: agency.id } });
    expect(await getSessionUser(db, "forged-token", now)).toBeNull();
    expect(await getSessionUser(db, undefined, now)).toBeNull();
    expect(await getSessionUser(db, token, new Date(now.getTime() + SESSION_TTL_MS))).toBeNull();
    await deleteSession(db, token);
    expect(await getSessionUser(db, token, now)).toBeNull();
  });

  it("locks branding below the agency plan and validates it on the agency plan", async () => {
    const { db, agency } = await setup("pro");
    await rejectsWith(updateAgencyProfile(db, agency, { name: "Studio", brandColor: "#112233" }), "brandingLocked");
    expect((await updateAgencyProfile(db, agency, { name: "Renamed" })).name).toBe("Renamed");

    const top = await newAccount(db, "agency");
    await rejectsWith(updateAgencyProfile(db, top.agency, { name: "S", logoUrl: "javascript:alert(1)" }), "invalidUrl");
    await rejectsWith(updateAgencyProfile(db, top.agency, { name: "S", brandColor: "blue" }), "invalidColor");
    const saved = await updateAgencyProfile(db, top.agency, { name: "S", logoUrl: "https://cdn.example.com/logo.svg", brandColor: "#112233" });
    expect(saved).toMatchObject({ logoUrl: "https://cdn.example.com/logo.svg", brandColor: "#112233" });
  });
});

describe("projects and templates", () => {
  it("creates a project from a template with a live portal link", async () => {
    const { db, agency } = await setup();
    const { project, link } = await createProject(db, agency, { ...webProject, budgetMinor: 1_000_000, currency: "USD" });
    const bundle = await getProjectBundle(db, agency.id, project.id);

    expect(bundle.client.name).toBe("Acme Inc.");
    expect(bundle.checklist.map((item) => item.type)).toEqual(["file", "file", "text", "text", "confirm"]);
    expect(bundle.checklist.every((item) => item.status === "pending")).toBe(true);
    expect(bundle.milestones.map((m) => m.title)).toEqual(["Wireframes", "Visual design", "Staging site", "Launch"]);
    expect(bundle.invoices.map((i) => [i.kind, i.amountMinor, i.status])).toEqual([
      ["deposit", 300_000, "scheduled"],
      ["interim", 400_000, "scheduled"],
      ["final", 300_000, "scheduled"],
    ]);
    expect(bundle.link?.token).toBe(link.token);
    expect(bundle.progress.overall).toEqual({ done: 0, total: 9, percent: 0 });
  });

  it("writes template content in the chosen language", async () => {
    const { db, agency } = await setup();
    const { project } = await createProject(db, agency, { ...webProject, templateKey: "branding", locale: "ko" });
    const bundle = await getProjectBundle(db, agency.id, project.id);
    expect(bundle.checklist[0].title).toBe("브랜드 소개 작성");
    expect(bundle.invoices[0].label).toBe("계약금");
  });

  it("creates a blank project and rejects unknown templates", async () => {
    const { db, agency } = await setup("pro");
    const { project } = await createProject(db, agency, { ...webProject, templateKey: "blank" });
    const bundle = await getProjectBundle(db, agency.id, project.id);
    expect([bundle.checklist.length, bundle.milestones.length, bundle.invoices.length]).toEqual([0, 0, 0]);
    await rejectsWith(createProject(db, agency, { ...webProject, templateKey: "nope" }), "invalidInput");
    await rejectsWith(createProject(db, agency, { ...webProject, projectName: "  " }), "invalidInput");
  });

  it("reuses an existing client but not another agency's", async () => {
    const { db, agency } = await setup("pro");
    const first = await createProject(db, agency, webProject);
    const second = await createProject(db, agency, { projectName: "Phase 2", templateKey: "blank", locale: "en", clientId: first.project.clientId });
    expect(second.project.clientId).toBe(first.project.clientId);

    const other = await newAccount(db);
    await rejectsWith(
      createProject(db, other.agency, { projectName: "Steal", templateKey: "blank", locale: "en", clientId: first.project.clientId }),
      "notFound",
    );
  });

  it("duplicates structure but not client answers, approvals or the link", async () => {
    const { db, agency } = await setup("pro");
    const source = await createProject(db, agency, { ...webProject, budgetMinor: 500_000 });
    const before = await getProjectBundle(db, agency.id, source.project.id);
    await submitTextItem(db, source.project.id, before.checklist[2].id, "We sell bikes");
    await saveMilestoneDeliverable(db, agency.id, before.milestones[0].id, { note: "v1", requestApproval: true });
    await approveMilestone(db, source.project.id, before.milestones[0].id);
    await addChecklistItem(db, agency.id, source.project.id, { title: "Custom item", type: "confirm" });

    const copy = await duplicateProject(db, agency, source.project.id, { projectName: "Beta website", clientName: "Beta LLC" });
    const bundle = await getProjectBundle(db, agency.id, copy.project.id);

    expect(bundle.client.name).toBe("Beta LLC");
    expect(bundle.checklist.map((i) => i.title)).toEqual([...before.checklist.map((i) => i.title), "Custom item"]);
    expect(bundle.checklist.every((i) => i.status === "pending" && i.responseText === null)).toBe(true);
    expect(bundle.milestones.every((m) => m.status === "upcoming" && m.note === null && m.feedback.length === 0)).toBe(true);
    expect(bundle.invoices.map((i) => i.amountMinor)).toEqual([150_000, 200_000, 150_000]);
    expect(copy.link.token).not.toBe(source.link.token);
  });

  it("keeps the same client when duplicating without a client name", async () => {
    const { db, agency } = await setup("pro");
    const source = await createProject(db, agency, webProject);
    const copy = await duplicateProject(db, agency, source.project.id, { projectName: "Round two" });
    expect(copy.project.clientId).toBe(source.project.clientId);
  });

  it("hides other agencies' projects", async () => {
    const { db, agency } = await setup();
    const { project } = await createProject(db, agency, webProject);
    const other = await newAccount(db);
    await rejectsWith(getProjectBundle(db, other.agency.id, project.id), "notFound");
    await rejectsWith(reissuePortalLink(db, other.agency, project.id), "notFound");
    await rejectsWith(archiveProject(db, other.agency.id, project.id), "notFound");
    expect(await listProjectOverviews(db, other.agency.id)).toEqual([]);
  });

  it("summarises progress and pending client actions per project", async () => {
    const { db, agency } = await setup("pro");
    const { project } = await createProject(db, agency, webProject);
    const bundle = await getProjectBundle(db, agency.id, project.id);
    await confirmItem(db, project.id, bundle.checklist[4].id);
    await saveMilestoneDeliverable(db, agency.id, bundle.milestones[0].id, { deliverableUrl: "https://figma.com/x", requestApproval: true });
    await updateInvoice(db, agency.id, bundle.invoices[0].id, { ...bundle.invoices[0], status: "due", paymentUrl: undefined });

    const [overview] = await listProjectOverviews(db, agency.id);
    expect(overview.progress.overall).toEqual({ done: 1, total: 9, percent: 11 });
    expect(overview.steps).toEqual([false, false, false, false, true, false, false, false, false]);
    expect(overview.linkState).toBe("active");
    expect(overview.pending.map((p) => p.kind)).toEqual(["checklist", "checklist", "checklist", "checklist", "approval", "payment"]);
  });
});

describe("plan limits on active portals", () => {
  it("free: blocks the second project and reports the limit", async () => {
    const { db, agency } = await setup("free");
    await createProject(db, agency, webProject);
    const second = createProject(db, agency, { ...webProject, projectName: "Second" });
    await rejectsWith(second, "planLimit");
    await expect(second).rejects.toMatchObject({ detail: { limit: 1 } });
    expect(await listProjectOverviews(db, agency.id)).toHaveLength(1);
  });

  it("pro: allows fifteen and blocks the sixteenth", async () => {
    const { db, agency } = await setup("pro");
    for (let index = 0; index < 15; index += 1) {
      await createProject(db, agency, { projectName: `P${index}`, templateKey: "blank", locale: "en", clientName: "C" });
    }
    expect(await countActivePortals(db, agency.id)).toBe(15);
    await rejectsWith(createProject(db, agency, { projectName: "P15", templateKey: "blank", locale: "en", clientName: "C" }), "planLimit");
  });

  it("agency: has no limit", async () => {
    const { db, agency } = await setup("agency");
    for (let index = 0; index < 17; index += 1) {
      await createProject(db, agency, { projectName: `P${index}`, templateKey: "blank", locale: "en", clientName: "C" });
    }
    expect(await countActivePortals(db, agency.id)).toBe(17);
  });

  it("upgrading lifts the limit immediately", async () => {
    const { db, agency } = await setup("free");
    await createProject(db, agency, webProject);
    const [upgraded] = await db.update(agencies).set({ planTier: "pro" }).where(eq(agencies.id, agency.id)).returning();
    await expect(createProject(db, upgraded, { ...webProject, projectName: "Second" })).resolves.toBeDefined();
  });

  it("frees the slot when a link is revoked, expires, or the project is archived", async () => {
    const { db, agency } = await setup("free");
    const now = new Date("2026-06-15T00:00:00Z");
    const first = await createProject(db, agency, webProject, now);

    await revokePortalLink(db, agency.id, first.project.id, now);
    expect(await countActivePortals(db, agency.id, now)).toBe(0);
    const second = await createProject(db, agency, { ...webProject, projectName: "Second" }, now);

    await setPortalExpiry(db, agency.id, second.project.id, "7", now);
    expect(await countActivePortals(db, agency.id, new Date(now.getTime() + 8 * DAY))).toBe(0);

    await setPortalExpiry(db, agency.id, second.project.id, "never", now);
    await archiveProject(db, agency.id, second.project.id);
    expect(await countActivePortals(db, agency.id, now)).toBe(0);
  });

  it("duplicating and restoring also need a free slot", async () => {
    const { db, agency } = await setup("free");
    const first = await createProject(db, agency, webProject);
    await rejectsWith(duplicateProject(db, agency, first.project.id, { projectName: "Copy" }), "planLimit");

    await archiveProject(db, agency.id, first.project.id);
    await createProject(db, agency, { ...webProject, projectName: "Second" });
    await rejectsWith(restoreProject(db, agency, first.project.id), "planLimit");
  });

  it("does not count another agency's portals", async () => {
    const { db, agency } = await setup("free");
    const other = await newAccount(db, "free");
    await createProject(db, other.agency, webProject);
    await expect(createProject(db, agency, webProject)).resolves.toBeDefined();
  });
});

describe("plan limits when requests race", () => {
  const now = new Date("2026-06-15T00:00:00Z");

  /**
   * Replays the race the re-check exists for. A request has passed its capacity check and is
   * about to write (`method(table)`); at that instant `rival` runs, standing in for a second
   * request that took the last slot in between. `rival` must be synchronous, which the unit
   * tests' better-sqlite3 database allows through `.run()`.
   */
  function withRival(db: Db, method: "insert" | "update", table: unknown, rival: (sync: BetterSQLite3Database) => void): Db {
    let fired = false;
    return new Proxy(db, {
      get(target, property, receiver) {
        const value = Reflect.get(target, property, receiver);
        if (property !== method) return value;
        return (...args: unknown[]) => {
          if (args[0] === table && !fired) {
            fired = true;
            rival(target as unknown as BetterSQLite3Database);
          }
          return (value as (...inner: unknown[]) => unknown).apply(target, args);
        };
      },
    }) as Db;
  }

  /** A Free agency whose only slot is free, plus a dormant project a rival can bring back in one write. */
  async function freeAgencyWithDormantProject() {
    const context = await setup("free");
    const dormant = await createProject(context.db, context.agency, { ...webProject, projectName: "Dormant" }, now);
    await archiveProject(context.db, context.agency.id, dormant.project.id);
    const reviveDormant = (sync: BetterSQLite3Database) =>
      void sync.update(projects).set({ status: "active" }).where(eq(projects.id, dormant.project.id)).run();
    return { ...context, dormant, reviveDormant };
  }

  const overview = async (db: Db, agencyId: string, projectId: string) =>
    (await listProjectOverviews(db, agencyId, now)).find((entry) => entry.project.id === projectId);

  it("a project created over the limit is archived and its link revoked", async () => {
    const { db, agency, dormant, reviveDormant } = await freeAgencyWithDormantProject();
    const racing = withRival(db, "insert", projects, reviveDormant);

    await rejectsWith(createProject(racing, agency, { ...webProject, projectName: "Late" }, now), "planLimit");

    expect(await countActivePortals(db, agency.id, now)).toBe(1);
    expect((await overview(db, agency.id, dormant.project.id))?.project.status).toBe("active");
    const late = (await listProjectOverviews(db, agency.id, now)).find((entry) => entry.project.name === "Late");
    expect(late).toMatchObject({ project: { status: "archived" }, linkState: "revoked" });
    expect(await resolvePortal(db, late!.link!.token, now)).toMatchObject({ ok: false, reason: "revoked" });
  });

  it("a duplicate created over the limit is archived and its link revoked", async () => {
    const { db, agency, dormant, reviveDormant } = await freeAgencyWithDormantProject();
    const racing = withRival(db, "insert", projects, reviveDormant);

    await rejectsWith(duplicateProject(racing, agency, dormant.project.id, { projectName: "Copy" }, now), "planLimit");

    expect(await countActivePortals(db, agency.id, now)).toBe(1);
    const copy = (await listProjectOverviews(db, agency.id, now)).find((entry) => entry.project.name === "Copy");
    expect(copy).toMatchObject({ project: { status: "archived" }, linkState: "revoked" });
  });

  it("a restore that lands over the limit is put back in the archive", async () => {
    const { db, agency, dormant, reviveDormant } = await freeAgencyWithDormantProject();
    const second = await createProject(db, agency, { ...webProject, projectName: "Second" }, now);
    await archiveProject(db, agency.id, second.project.id);
    const racing = withRival(db, "update", projects, reviveDormant);

    await rejectsWith(restoreProject(racing, agency, second.project.id, now), "planLimit");

    expect(await countActivePortals(db, agency.id, now)).toBe(1);
    expect((await overview(db, agency.id, second.project.id))?.project.status).toBe("archived");
    expect((await overview(db, agency.id, dormant.project.id))?.project.status).toBe("active");
    // The link itself was never touched, so restoring works once a slot is free again.
    await archiveProject(db, agency.id, dormant.project.id);
    await restoreProject(db, agency, second.project.id, now);
    expect((await resolvePortal(db, second.link.token, now)).ok).toBe(true);
  });

  it("a reissued link that lands over the limit is revoked again", async () => {
    const { db, agency, reviveDormant } = await freeAgencyWithDormantProject();
    const second = await createProject(db, agency, { ...webProject, projectName: "Second" }, now);
    await revokePortalLink(db, agency.id, second.project.id, now);
    const racing = withRival(db, "insert", portalLinks, reviveDormant);

    await rejectsWith(reissuePortalLink(racing, agency, second.project.id, "never", now), "planLimit");

    expect(await countActivePortals(db, agency.id, now)).toBe(1);
    expect(await overview(db, agency.id, second.project.id)).toMatchObject({ project: { status: "active" }, linkState: "revoked" });
  });

  it("leaves the request alone when the re-check finds room", async () => {
    const { db, agency } = await setup("pro");
    const first = await createProject(db, agency, webProject, now);
    const copy = await duplicateProject(db, agency, first.project.id, { projectName: "Copy" }, now);
    await archiveProject(db, agency.id, copy.project.id);
    await restoreProject(db, agency, copy.project.id, now);
    expect(await countActivePortals(db, agency.id, now)).toBe(2);
    expect((await listProjectOverviews(db, agency.id, now)).every((entry) => entry.linkState === "active")).toBe(true);
  });

  it("simultaneous creations never leave a Free agency with more than one active portal", async () => {
    const { db, agency } = await setup("free");
    const results = await Promise.allSettled(
      ["A", "B", "C"].map((name) => createProject(db, agency, { ...webProject, projectName: name, clientName: `Client ${name}` }, now)),
    );

    expect(await countActivePortals(db, agency.id, now)).toBeLessThanOrEqual(1);
    const rejected = results.filter((result) => result.status === "rejected");
    expect(rejected.length).toBeGreaterThanOrEqual(2);
    for (const result of rejected) expect(result.reason).toMatchObject({ code: "planLimit" });
    // Whatever was written by a rejected request has been taken out of circulation.
    const all = await listProjectOverviews(db, agency.id, now);
    expect(all.filter((entry) => entry.project.status === "active" && entry.linkState === "active").length).toBeLessThanOrEqual(1);
    expect(all.filter((entry) => entry.project.status === "archived").every((entry) => entry.linkState === "revoked")).toBe(true);
  });
});

describe("portal link lifecycle", () => {
  const now = new Date("2026-06-15T00:00:00Z");

  it("reissuing invalidates the old URL and issues a new one, even at the plan limit", async () => {
    const { db, agency } = await setup("free");
    const { project, link } = await createProject(db, agency, webProject, now);
    const fresh = await reissuePortalLink(db, agency, project.id, "30", new Date(now.getTime() + 1000));

    expect(fresh.token).not.toBe(link.token);
    expect(fresh.expiresAt?.getTime()).toBe(now.getTime() + 1000 + 30 * DAY);
    expect(await resolvePortal(db, link.token, now)).toEqual({ ok: false, reason: "revoked", agencyName: agency.name });
    expect((await resolvePortal(db, fresh.token, now)).ok).toBe(true);
    const live = (await db.select().from(portalLinks).where(eq(portalLinks.projectId, project.id))).filter((row) => !row.revokedAt);
    expect(live).toHaveLength(1);
  });

  it("reissuing a dead link needs a free slot", async () => {
    const { db, agency } = await setup("free");
    const first = await createProject(db, agency, webProject, now);
    await revokePortalLink(db, agency.id, first.project.id, now);
    await createProject(db, agency, { ...webProject, projectName: "Second" }, now);
    await rejectsWith(reissuePortalLink(db, agency, first.project.id, "never", now), "planLimit");
  });

  it("expires on schedule and can be extended while still live", async () => {
    const { db, agency } = await setup();
    const { project, link } = await createProject(db, agency, webProject, now);
    await setPortalExpiry(db, agency.id, project.id, "7", now);

    expect((await resolvePortal(db, link.token, new Date(now.getTime() + 6 * DAY))).ok).toBe(true);
    expect(await resolvePortal(db, link.token, new Date(now.getTime() + 7 * DAY))).toEqual({
      ok: false,
      reason: "expired",
      agencyName: agency.name,
    });

    await setPortalExpiry(db, agency.id, project.id, "never", now);
    expect((await resolvePortal(db, link.token, new Date(now.getTime() + 400 * DAY))).ok).toBe(true);
  });

  it("refuses to change the expiry of a link that is already dead", async () => {
    const { db, agency } = await setup();
    const { project } = await createProject(db, agency, webProject, now);
    await revokePortalLink(db, agency.id, project.id, now);
    await rejectsWith(setPortalExpiry(db, agency.id, project.id, "30", now), "linkInactive");
  });

  it("rejects unknown and malformed tokens without a lookup error", async () => {
    const { db } = await setup();
    expect(await resolvePortal(db, "x".repeat(43))).toEqual({ ok: false, reason: "not_found" });
    expect(await resolvePortal(db, "' OR 1=1 --")).toEqual({ ok: false, reason: "not_found" });
    expect(await resolvePortal(db, "")).toEqual({ ok: false, reason: "not_found" });
    expect(await resolvePortal(db, "x".repeat(43))).not.toHaveProperty("agencyName");
  });

  it("closes the portal while archived and reopens it on restore", async () => {
    const { db, agency } = await setup();
    const { project, link } = await createProject(db, agency, webProject, now);
    await archiveProject(db, agency.id, project.id);
    expect(await resolvePortal(db, link.token, now)).toEqual({ ok: false, reason: "archived", agencyName: agency.name });
    await restoreProject(db, agency, project.id, now);
    expect((await resolvePortal(db, link.token, now)).ok).toBe(true);
  });
});

describe("client portal actions", () => {
  async function project() {
    const context = await setup("pro");
    const created = await createProject(context.db, context.agency, webProject);
    const bundle = await getProjectBundle(context.db, context.agency.id, created.project.id);
    return { ...context, ...created, bundle, storage: new MemoryStorage() };
  }
  const png = { name: "logo.png", type: "image/png", bytes: new Uint8Array([137, 80, 78, 71]) };

  it("completing each kind of item moves progress forward", async () => {
    const { db, agency, project: p, bundle, storage } = await project();
    const [logo, , about, , sitemap] = bundle.checklist;

    await uploadItemFile(db, storage, p.id, logo.id, png);
    await submitTextItem(db, p.id, about.id, "  We build bikes.  ");
    await confirmItem(db, p.id, sitemap.id);

    const after = await getProjectBundle(db, agency.id, p.id);
    expect(after.progress.onboarding).toEqual({ done: 3, total: 5, percent: 60 });
    expect(after.checklist[0].uploads).toMatchObject([{ fileName: "logo.png", mimeType: "image/png", size: 4 }]);
    expect(after.checklist[2].responseText).toBe("We build bikes.");
    expect(after.checklist[4].completedAt).toBeInstanceOf(Date);
    expect(storage.files.size).toBe(1);
  });

  it("stores files under a server-generated key, never the client's file name", async () => {
    const { db, project: p, bundle, storage } = await project();
    const upload = await uploadItemFile(db, storage, p.id, bundle.checklist[0].id, { ...png, name: "../../etc/passwd" });
    expect(upload.fileName).toBe("passwd");
    expect(upload.storageKey).toMatch(new RegExp(`^${p.id}/[0-9a-f-]{36}$`));
  });

  it("rejects empty and oversized files and leaves the item pending", async () => {
    const { db, agency, project: p, bundle, storage } = await project();
    const itemId = bundle.checklist[0].id;
    await rejectsWith(uploadItemFile(db, storage, p.id, itemId, { ...png, bytes: new Uint8Array(0) }), "fileMissing");
    await rejectsWith(uploadItemFile(db, storage, p.id, itemId, { ...png, bytes: new Uint8Array(MAX_UPLOAD_BYTES + 1) }), "fileTooLarge");
    expect((await getProjectBundle(db, agency.id, p.id)).checklist[0].status).toBe("pending");
    expect(storage.files.size).toBe(0);
  });

  it("keeps the newest files of an item and deletes the one a new upload replaces", async () => {
    const { db, agency, project: p, bundle, storage } = await project();
    const itemId = bundle.checklist[0].id;
    const sent = [];
    for (let index = 0; index < MAX_UPLOADS_PER_ITEM + 2; index += 1) {
      sent.push(await uploadItemFile(db, storage, p.id, itemId, { ...png, name: `v${index + 1}.png` }, new Date(1_000 * (index + 1))));
    }

    const after = await getProjectBundle(db, agency.id, p.id);
    expect(after.checklist[0].uploads.map((upload) => upload.fileName)).toEqual(["v3.png", "v4.png", "v5.png"]);
    // The two oldest files are gone from storage as well, not only from the table.
    expect([...storage.files.keys()].sort()).toEqual(sent.slice(2).map((upload) => upload.storageKey).sort());
    expect(await findUpload(db, sent[0].id, { projectId: p.id })).toBeNull();
  });

  it("does not fail an upload when the replaced file cannot be deleted from storage", async () => {
    const { db, agency, project: p, bundle } = await project();
    const itemId = bundle.checklist[0].id;
    class FlakyStorage extends MemoryStorage {
      deleteCalls: string[] = [];
      async delete(key: string) {
        this.deleteCalls.push(key);
        throw new Error("storage unavailable");
      }
    }
    const storage = new FlakyStorage();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => logged.mockRestore());

    const first = await uploadItemFile(db, storage, p.id, itemId, png, new Date(1_000));
    for (let index = 1; index <= MAX_UPLOADS_PER_ITEM; index += 1) {
      await uploadItemFile(db, storage, p.id, itemId, png, new Date(1_000 * (index + 1)));
    }
    expect(storage.deleteCalls).toEqual([first.storageKey]);
    expect(logged).toHaveBeenCalledOnce();
    expect((await getProjectBundle(db, agency.id, p.id)).checklist[0].uploads).toHaveLength(MAX_UPLOADS_PER_ITEM);
  });

  it("caps how many files a project can hold", async () => {
    const { db, agency, project: p, bundle, storage } = await project();
    const [full, other] = bundle.checklist.filter((item) => item.type === "file");
    const filler = await addChecklistItem(db, agency.id, p.id, { title: "Bulk material", type: "file" });
    const row = (checklistItemId: string, index: number) => ({
      projectId: p.id,
      checklistItemId,
      fileName: `f${index}`,
      mimeType: "image/png",
      size: 4,
      storageKey: `${p.id}/seed-${checklistItemId}-${index}`,
      createdAt: new Date(index),
    });
    await db.insert(uploads).values([
      ...Array.from({ length: MAX_UPLOADS_PER_ITEM }, (_, index) => row(full.id, index)),
      ...Array.from({ length: MAX_PROJECT_UPLOADS - MAX_UPLOADS_PER_ITEM }, (_, index) => row(filler.id, index)),
    ]);

    await rejectsWith(uploadItemFile(db, storage, p.id, other.id, png), "uploadLimit");
    expect(storage.files.size).toBe(0);
    expect((await getProjectBundle(db, agency.id, p.id)).checklist.find((item) => item.id === other.id)?.status).toBe("pending");

    // Replacing a file on an item that is already full does not add to the total, so it still works.
    await uploadItemFile(db, storage, p.id, full.id, png);
    expect(await db.select().from(uploads).where(eq(uploads.projectId, p.id))).toHaveLength(MAX_PROJECT_UPLOADS);
  });

  it("caps the total size of a project's files", async () => {
    const { db, project: p, bundle, storage } = await project();
    const [first, second] = bundle.checklist.filter((item) => item.type === "file");
    await db.insert(uploads).values({
      projectId: p.id,
      checklistItemId: first.id,
      fileName: "archive.zip",
      mimeType: "application/zip",
      size: MAX_PROJECT_UPLOAD_BYTES - 4,
      storageKey: `${p.id}/seed-archive`,
    });

    await uploadItemFile(db, storage, p.id, second.id, png); // 4 bytes: exactly at the ceiling
    await rejectsWith(uploadItemFile(db, storage, p.id, second.id, { ...png, bytes: new Uint8Array(1) }), "uploadLimit");
    expect(storage.files.size).toBe(1);
  });

  it("rejects the wrong response type and blank answers", async () => {
    const { db, project: p, bundle, storage } = await project();
    const [fileItem, , textItem] = bundle.checklist;
    await rejectsWith(submitTextItem(db, p.id, fileItem.id, "hello"), "wrongItemType");
    await rejectsWith(confirmItem(db, p.id, textItem.id), "wrongItemType");
    await rejectsWith(uploadItemFile(db, storage, p.id, textItem.id, png), "wrongItemType");
    await rejectsWith(submitTextItem(db, p.id, textItem.id, "   "), "invalidInput");
  });

  it("cannot touch items or milestones that belong to a different project", async () => {
    const { db, agency, bundle } = await project();
    const other = await createProject(db, agency, { ...webProject, projectName: "Other" });
    await rejectsWith(confirmItem(db, other.project.id, bundle.checklist[4].id), "notFound");
    await saveMilestoneDeliverable(db, agency.id, bundle.milestones[0].id, { note: "ready", requestApproval: true });
    await rejectsWith(approveMilestone(db, other.project.id, bundle.milestones[0].id), "notFound");
  });

  it("the agency can reopen an item and delete one along with its files", async () => {
    const { db, agency, project: p, bundle, storage } = await project();
    await uploadItemFile(db, storage, p.id, bundle.checklist[0].id, png);
    await reopenChecklistItem(db, agency.id, bundle.checklist[0].id);
    let after = await getProjectBundle(db, agency.id, p.id);
    expect(after.checklist[0]).toMatchObject({ status: "pending", completedAt: null });
    expect(after.checklist[0].uploads).toHaveLength(1);

    await deleteChecklistItem(db, storage, agency.id, bundle.checklist[0].id);
    after = await getProjectBundle(db, agency.id, p.id);
    expect(after.checklist).toHaveLength(4);
    expect(storage.files.size).toBe(0);
  });

  it("scopes file downloads to the project (portal) or the agency (dashboard)", async () => {
    const { db, agency, project: p, bundle, storage } = await project();
    const upload = await uploadItemFile(db, storage, p.id, bundle.checklist[0].id, png);
    const stranger = await newAccount(db);
    expect((await findUpload(db, upload.id, { projectId: p.id }))?.id).toBe(upload.id);
    expect((await findUpload(db, upload.id, { agencyId: agency.id }))?.id).toBe(upload.id);
    expect(await findUpload(db, upload.id, { projectId: "another-project" })).toBeNull();
    expect(await findUpload(db, upload.id, { agencyId: stranger.agency.id })).toBeNull();
    expect(await findUpload(db, "missing", { agencyId: agency.id })).toBeNull();
  });
});

describe("milestone approval", () => {
  async function inReview() {
    const context = await setup();
    const { project } = await createProject(context.db, context.agency, webProject);
    const bundle = await getProjectBundle(context.db, context.agency.id, project.id);
    const milestone = bundle.milestones[0];
    await saveMilestoneDeliverable(context.db, context.agency.id, milestone.id, {
      deliverableUrl: "https://figma.com/file/wireframes",
      note: "First pass",
      requestApproval: true,
    });
    return { ...context, project, milestone };
  }
  const reload = async (c: Awaited<ReturnType<typeof inReview>>) =>
    (await getProjectBundle(c.db, c.agency.id, c.project.id)).milestones[0];

  it("requesting approval needs something to review and a safe link", async () => {
    const { db, agency } = await setup();
    const { project } = await createProject(db, agency, webProject);
    const [milestone] = (await getProjectBundle(db, agency.id, project.id)).milestones;
    await rejectsWith(saveMilestoneDeliverable(db, agency.id, milestone.id, { requestApproval: true }), "deliverableRequired");
    await rejectsWith(saveMilestoneDeliverable(db, agency.id, milestone.id, { deliverableUrl: "javascript:alert(1)" }), "invalidUrl");
    const draft = await saveMilestoneDeliverable(db, agency.id, milestone.id, { note: "draft only" });
    expect(draft.status).toBe("upcoming");
  });

  it("the client cannot decide on a milestone that was never sent for review", async () => {
    const { db, agency } = await setup();
    const { project } = await createProject(db, agency, webProject);
    const [milestone] = (await getProjectBundle(db, agency.id, project.id)).milestones;
    await rejectsWith(approveMilestone(db, project.id, milestone.id), "notAwaitingApproval");
    await rejectsWith(requestRevision(db, project.id, milestone.id, "change it"), "notAwaitingApproval");
  });

  it("approve records the decision and counts toward progress", async () => {
    const context = await inReview();
    const approved = await approveMilestone(context.db, context.project.id, context.milestone.id);
    expect(approved.status).toBe("approved");
    expect(approved.decidedAt).toBeInstanceOf(Date);
    const milestone = await reload(context);
    expect(milestone.feedback.map((entry) => entry.action)).toEqual(["submitted", "approved"]);
    expect((await getProjectBundle(context.db, context.agency.id, context.project.id)).progress.delivery.done).toBe(1);
    await rejectsWith(approveMilestone(context.db, context.project.id, context.milestone.id), "notAwaitingApproval");
  });

  it("a revision request requires a comment and keeps it for the agency", async () => {
    const context = await inReview();
    await rejectsWith(requestRevision(context.db, context.project.id, context.milestone.id, "  "), "commentRequired");
    await requestRevision(context.db, context.project.id, context.milestone.id, "Make the logo bigger");
    const milestone = await reload(context);
    expect(milestone.status).toBe("revision_requested");
    expect(milestone.feedback.at(-1)).toMatchObject({ action: "revision_requested", comment: "Make the logo bigger" });
  });

  it("runs the full loop: revision requested, resubmitted, approved", async () => {
    const context = await inReview();
    await requestRevision(context.db, context.project.id, context.milestone.id, "Tighter spacing");
    await saveMilestoneDeliverable(context.db, context.agency.id, context.milestone.id, { deliverableUrl: "https://figma.com/file/v2", requestApproval: true });
    expect((await reload(context)).status).toBe("in_review");
    await approveMilestone(context.db, context.project.id, context.milestone.id);
    const milestone = await reload(context);
    expect(milestone.feedback.map((entry) => entry.action)).toEqual(["submitted", "revision_requested", "submitted", "approved"]);
    await rejectsWith(saveMilestoneDeliverable(context.db, context.agency.id, context.milestone.id, { note: "again", requestApproval: true }), "invalidInput");
  });

  it("a new milestone goes to the end of the list", async () => {
    const { db, agency, project } = await inReview();
    await addMilestone(db, agency.id, project.id, { title: "Handover" });
    expect((await getProjectBundle(db, agency.id, project.id)).milestones.at(-1)?.title).toBe("Handover");
  });
});

describe("invoices", () => {
  it("adds, validates and marks invoices paid", async () => {
    const { db, agency } = await setup();
    const { project } = await createProject(db, agency, { ...webProject, templateKey: "blank" });
    const base = { label: "Deposit", kind: "deposit" as const, amountMinor: 150_000, currency: "USD", status: "due" as const, dueDate: null };

    await rejectsWith(addInvoice(db, agency.id, project.id, { ...base, amountMinor: null }), "invalidAmount");
    await rejectsWith(addInvoice(db, agency.id, project.id, { ...base, currency: "DOGE" }), "invalidAmount");
    await rejectsWith(addInvoice(db, agency.id, project.id, { ...base, paymentUrl: "javascript:void(0)" }), "invalidUrl");
    await rejectsWith(addInvoice(db, agency.id, project.id, { ...base, label: " " }), "invalidInput");

    const invoice = await addInvoice(db, agency.id, project.id, { ...base, paymentUrl: "https://buy.stripe.com/test_123" });
    expect(invoice).toMatchObject({ status: "due", paidAt: null, paymentUrl: "https://buy.stripe.com/test_123" });

    const paidAt = new Date("2026-07-01T00:00:00Z");
    const paid = await updateInvoice(db, agency.id, invoice.id, { ...base, status: "paid" }, paidAt);
    expect(paid.paidAt?.getTime()).toBe(paidAt.getTime());
    const edited = await updateInvoice(db, agency.id, invoice.id, { ...base, label: "Deposit (30%)", status: "paid" }, new Date("2026-08-01T00:00:00Z"));
    expect(edited.paidAt?.getTime()).toBe(paidAt.getTime());
    expect((await updateInvoice(db, agency.id, invoice.id, { ...base, status: "due" })).paidAt).toBeNull();
  });
});

describe("local file storage", () => {
  const dir = mkdtempSync(join(tmpdir(), "clientport-storage-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("round-trips bytes and returns null for missing files", async () => {
    const storage = new LocalFileStorage(dir);
    await storage.put("project/file-1", new Uint8Array([1, 2, 3]));
    expect(Array.from((await storage.get("project/file-1")) ?? [])).toEqual([1, 2, 3]);
    await storage.delete("project/file-1");
    expect(await storage.get("project/file-1")).toBeNull();
  });

  it("refuses keys that escape the storage root", async () => {
    const storage = new LocalFileStorage(dir);
    await expect(storage.put("../outside", new Uint8Array([1]))).rejects.toThrow("Invalid storage key");
    await expect(storage.get("../../etc/passwd")).rejects.toThrow("Invalid storage key");
  });

  it("sanitises file names for display and download headers", () => {
    expect(sanitizeFileName("C:\\Users\\me\\logo final.png")).toBe("logo final.png");
    expect(sanitizeFileName('evil"\r\nSet-Cookie: x.pdf')).toBe("evilSet-Cookie x.pdf");
    expect(sanitizeFileName("")).toBe("file");
  });
});
