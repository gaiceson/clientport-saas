import { describe, expect, it } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { ServiceError } from "@/lib/services/errors";
import { approveMilestone, resolvePortal } from "@/lib/services/portal";
import {
  archiveProject,
  countActivePortals,
  createProject,
  createSampleProject,
  duplicateProject,
  getProjectBundle,
  listProjectOverviews,
} from "@/lib/services/projects";
import { newAccount, setup } from "./helpers";

const rejectsWith = async (promise: Promise<unknown>, code: string) => {
  await expect(promise).rejects.toBeInstanceOf(ServiceError);
  await expect(promise).rejects.toMatchObject({ code });
};

const sample = (locale: "en" | "ko" | "ja" | "es" = "en") => ({
  locale,
  projectName: dictionaries[locale]["sample.projectName"],
  clientName: dictionaries[locale]["sample.clientName"],
  answer: dictionaries[locale]["sample.answer"],
  note: dictionaries[locale]["sample.note"],
});
const real = { projectName: "Acme website", templateKey: "web", locale: "en", clientName: "Acme Inc." } as const;

describe("sample project", () => {
  it("is a website project already under way, with a live portal link", async () => {
    const { db, agency } = await setup();
    const now = new Date("2026-06-01T09:00:00Z");
    const { project, link, created } = await createSampleProject(db, agency, sample(), now);
    expect(created).toBe(true);
    expect(project).toMatchObject({ name: "Sample · Website redesign", isSample: true, status: "active", templateKey: "web" });

    const bundle = await getProjectBundle(db, agency.id, project.id);
    expect(bundle.client.name).toBe("Sample Client Co.");
    // One written answer is in; the files are still for the visitor to try.
    const done = bundle.checklist.filter((item) => item.status === "done");
    expect(done).toHaveLength(1);
    expect(done[0]).toMatchObject({ type: "text", responseText: dictionaries.en["sample.answer"], completedAt: now });
    // The first milestone waits for the client, which is the thing to try in the portal.
    expect(bundle.milestones.map((milestone) => milestone.status)).toEqual(["in_review", "upcoming", "upcoming", "upcoming"]);
    expect(bundle.milestones[0]).toMatchObject({ note: dictionaries.en["sample.note"], deliverableUrl: null });
    expect(bundle.milestones[0].feedback.map((entry) => entry.action)).toEqual(["submitted"]);
    // A budget split 30 / 40 / 30, deposit already paid.
    expect(bundle.invoices.map((invoice) => [invoice.kind, invoice.status, invoice.amountMinor, invoice.currency])).toEqual([
      ["deposit", "paid", 180_000, "USD"],
      ["interim", "scheduled", 240_000, "USD"],
      ["final", "scheduled", 180_000, "USD"],
    ]);
    expect(bundle.progress.overall).toMatchObject({ done: 1, total: 9 });
    expect(bundle.pending.length).toBeGreaterThan(0);

    // The client side works like any other portal.
    const access = await resolvePortal(db, link!.token, now);
    expect(access.ok && access.project.id).toBe(project.id);
    await expect(approveMilestone(db, project.id, bundle.milestones[0].id, now)).resolves.toMatchObject({ status: "approved" });
  });

  it("is written in the language of the person who asked for it, with that language's currency", async () => {
    const { db, agency } = await setup("pro");
    for (const [locale, currency, total] of [
      ["ko", "KRW", 6_000_000],
      ["ja", "JPY", 600_000],
      ["es", "USD", 600_000],
    ] as const) {
      const other = await newAccount(db, "free");
      const { project } = await createSampleProject(db, other.agency, sample(locale));
      const bundle = await getProjectBundle(db, other.agency.id, project.id);
      expect(project.name, locale).toBe(dictionaries[locale]["sample.projectName"]);
      expect(bundle.invoices.every((invoice) => invoice.currency === currency), locale).toBe(true);
      expect(bundle.invoices.reduce((sum, invoice) => sum + invoice.amountMinor, 0), locale).toBe(total);
    }
    expect(await listProjectOverviews(db, agency.id)).toHaveLength(0);
  });

  it("exists once: asking again returns the same project", async () => {
    const { db, agency } = await setup();
    const first = await createSampleProject(db, agency, sample());
    const again = await createSampleProject(db, agency, sample("ko"));
    expect(again).toMatchObject({ created: false, project: { id: first.project.id, name: "Sample · Website redesign" } });
    expect(again.link?.token).toBe(first.link?.token);
    expect(await listProjectOverviews(db, agency.id)).toHaveLength(1);

    // Once archived it is out of the way, and a fresh one can be made.
    await archiveProject(db, agency.id, first.project.id);
    const fresh = await createSampleProject(db, agency, sample());
    expect(fresh.created).toBe(true);
    expect(fresh.project.id).not.toBe(first.project.id);
  });

  it("holds a portal slot like any project", async () => {
    const { db, agency } = await setup("free");
    await createSampleProject(db, agency, sample());
    expect(await countActivePortals(db, agency.id)).toBe(1);

    const other = await setup("free");
    await createProject(other.db, other.agency, real);
    // A real project is never pushed aside for a sample.
    await rejectsWith(createSampleProject(other.db, other.agency, sample()), "planLimit");
    expect(await listProjectOverviews(other.db, other.agency.id)).toHaveLength(1);
  });

  it("gives way when a real project needs its slot on a full plan", async () => {
    const { db, agency } = await setup("free");
    const { project: sampleProject, link } = await createSampleProject(db, agency, sample());

    const { project } = await createProject(db, agency, real);
    expect(project).toMatchObject({ isSample: false, status: "active" });
    const overviews = await listProjectOverviews(db, agency.id);
    expect(overviews.find((entry) => entry.project.id === sampleProject.id)?.project.status).toBe("archived");
    expect(await countActivePortals(db, agency.id)).toBe(1);
    expect(await resolvePortal(db, link!.token)).toMatchObject({ ok: false, reason: "archived" });

    // With the sample gone the plan limit is what it always was.
    await rejectsWith(createProject(db, agency, { ...real, projectName: "Second" }), "planLimit");
    expect((await listProjectOverviews(db, agency.id)).filter((entry) => entry.project.status === "active")).toHaveLength(1);
  });

  it("stays when the plan still has room", async () => {
    const { db, agency } = await setup("pro");
    const { project: sampleProject } = await createSampleProject(db, agency, sample());
    await createProject(db, agency, real);
    const overviews = await listProjectOverviews(db, agency.id);
    expect(overviews.map((entry) => entry.project.status)).toEqual(["active", "active"]);
    expect(overviews.find((entry) => entry.project.id === sampleProject.id)?.project.isSample).toBe(true);
    expect(await countActivePortals(db, agency.id)).toBe(2);
  });

  it("does not make room for a copy, and a copy of the sample is an ordinary project", async () => {
    const free = await setup("free");
    const freeSample = await createSampleProject(free.db, free.agency, sample());
    await rejectsWith(duplicateProject(free.db, free.agency, freeSample.project.id, { projectName: "Copy" }), "planLimit");

    const pro = await setup("pro");
    const proSample = await createSampleProject(pro.db, pro.agency, sample());
    const { project: copy } = await duplicateProject(pro.db, pro.agency, proSample.project.id, { projectName: "Copy" });
    expect(copy.isSample).toBe(false);
  });

  it("never touches another agency's sample", async () => {
    const { db, agency } = await setup("free");
    const other = await newAccount(db, "free");
    const theirs = await createSampleProject(db, other.agency, sample());
    await createSampleProject(db, agency, sample());
    await createProject(db, agency, real);
    const [entry] = await listProjectOverviews(db, other.agency.id);
    expect(entry.project).toMatchObject({ id: theirs.project.id, status: "active" });
  });
});
