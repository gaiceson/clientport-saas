import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "@/db";
import {
  checklistItems,
  clients,
  invoices,
  milestoneFeedback,
  milestones,
  portalLinks,
  projects,
  uploads,
  type Agency,
  type ChecklistItem,
  type ChecklistType,
  type Client,
  type Invoice,
  type InvoiceKind,
  type InvoiceStatus,
  type Milestone,
  type MilestoneFeedback,
  type PortalLink,
  type Project,
  type Upload,
} from "@/db/schema";
import type { Locale } from "@/lib/i18n/dictionaries";
import { canActivatePortal, PLANS } from "@/lib/plans";
import { expiryFromPreset, generatePortalToken, isLinkActive, linkState, type ExpiryPreset, type LinkState } from "@/lib/portal-links";
import { computeProgress, pendingClientActions, type PendingAction, type Progress } from "@/lib/progress";
import type { FileStorage } from "@/lib/storage";
import { getTemplate, splitBudget } from "@/lib/templates";
import { defaultCurrency, isCurrency, isEmail, parseAmountToMinor, safeHttpUrl } from "@/lib/validation";
import { ServiceError } from "./errors";

export const BLANK_TEMPLATE = "blank";

// ---------------------------------------------------------------------------
// Plan limits

/** Projects that are not archived and have a link that is neither revoked nor expired. */
export async function countActivePortals(db: Db, agencyId: string, now: Date = new Date()): Promise<number> {
  const rows = await db
    .select({ projectId: portalLinks.projectId, expiresAt: portalLinks.expiresAt, revokedAt: portalLinks.revokedAt })
    .from(portalLinks)
    .innerJoin(projects, eq(projects.id, portalLinks.projectId))
    .where(and(eq(projects.agencyId, agencyId), eq(projects.status, "active"), isNull(portalLinks.revokedAt)));
  return new Set(rows.filter((row) => isLinkActive(row, now)).map((row) => row.projectId)).size;
}

async function assertPortalCapacity(db: Db, agency: Pick<Agency, "id" | "planTier">, now: Date): Promise<void> {
  const active = await countActivePortals(db, agency.id, now);
  if (!canActivatePortal(agency.planTier, active)) {
    throw new ServiceError("planLimit", { limit: PLANS[agency.planTier].portalLimit ?? 0 });
  }
}

/**
 * Second half of check → write → re-check. The queries here cannot share a
 * transaction (see src/db/index.ts), so two requests can both pass the first
 * check and both write. Counting again after the write catches that: whoever
 * finds the agency over its limit undoes its own change and fails. In a dead
 * heat both requests may be turned away; the limit is never left exceeded.
 */
async function confirmPortalCapacity(
  db: Db,
  agency: Pick<Agency, "id" | "planTier">,
  now: Date,
  undo: () => Promise<void>,
): Promise<void> {
  const limit = PLANS[agency.planTier].portalLimit;
  if (limit === null || (await countActivePortals(db, agency.id, now)) <= limit) return;
  await undo();
  throw new ServiceError("planLimit", { limit });
}

/** Takes a just-created project out of circulation: archived, with its link revoked. */
async function retireProject(db: Db, projectId: string, linkId: string, now: Date): Promise<void> {
  await db.update(portalLinks).set({ revokedAt: now }).where(eq(portalLinks.id, linkId));
  await db.update(projects).set({ status: "archived" }).where(eq(projects.id, projectId));
}

// ---------------------------------------------------------------------------
// Reads

async function getOwnedProject(db: Db, agencyId: string, projectId: string): Promise<Project> {
  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.agencyId, agencyId)));
  if (!project) throw new ServiceError("notFound");
  return project;
}

/** The link the dashboard shows: the live one if any, otherwise the most recently issued. */
function currentLink(links: PortalLink[]): PortalLink | null {
  const sorted = [...links].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return sorted.find((link) => !link.revokedAt) ?? sorted[0] ?? null;
}

async function getCurrentLink(db: Db, projectId: string): Promise<PortalLink | null> {
  return currentLink(await db.select().from(portalLinks).where(eq(portalLinks.projectId, projectId)));
}

export type ProjectBundle = {
  project: Project;
  client: Client;
  link: PortalLink | null;
  checklist: (ChecklistItem & { uploads: Upload[] })[];
  milestones: (Milestone & { feedback: MilestoneFeedback[] })[];
  invoices: Invoice[];
  progress: Progress;
  pending: PendingAction[];
};

/** Everything about one project. Callers must have authorised access to `projectId` already. */
export async function loadProjectBundle(db: Db, project: Project): Promise<ProjectBundle> {
  const [client] = await db.select().from(clients).where(eq(clients.id, project.clientId));
  const items = await db
    .select()
    .from(checklistItems)
    .where(eq(checklistItems.projectId, project.id))
    .orderBy(asc(checklistItems.sortOrder), asc(checklistItems.createdAt));
  const files = await db.select().from(uploads).where(eq(uploads.projectId, project.id)).orderBy(asc(uploads.createdAt));
  const steps = await db
    .select()
    .from(milestones)
    .where(eq(milestones.projectId, project.id))
    .orderBy(asc(milestones.sortOrder), asc(milestones.createdAt));
  const feedback = steps.length
    ? await db
        .select()
        .from(milestoneFeedback)
        .where(
          inArray(
            milestoneFeedback.milestoneId,
            steps.map((step) => step.id),
          ),
        )
        .orderBy(asc(milestoneFeedback.createdAt))
    : [];
  const bills = await db
    .select()
    .from(invoices)
    .where(eq(invoices.projectId, project.id))
    .orderBy(asc(invoices.sortOrder), asc(invoices.createdAt));

  return {
    project,
    client,
    link: await getCurrentLink(db, project.id),
    checklist: items.map((item) => ({ ...item, uploads: files.filter((file) => file.checklistItemId === item.id) })),
    milestones: steps.map((step) => ({ ...step, feedback: feedback.filter((entry) => entry.milestoneId === step.id) })),
    invoices: bills,
    progress: computeProgress(items, steps),
    pending: pendingClientActions(items, steps, bills),
  };
}

export async function getProjectBundle(db: Db, agencyId: string, projectId: string): Promise<ProjectBundle> {
  return loadProjectBundle(db, await getOwnedProject(db, agencyId, projectId));
}

export type ProjectOverview = {
  project: Project;
  client: Client;
  link: PortalLink | null;
  linkState: LinkState | "none";
  progress: Progress;
  pending: PendingAction[];
  /** One entry per checklist item then per milestone, in order. Drives the segmented progress track. */
  steps: boolean[];
};

export async function listProjectOverviews(db: Db, agencyId: string, now: Date = new Date()): Promise<ProjectOverview[]> {
  const rows = await db.select().from(projects).where(eq(projects.agencyId, agencyId)).orderBy(asc(projects.createdAt));
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);

  const allClients = await db.select().from(clients).where(eq(clients.agencyId, agencyId));
  const allLinks = await db.select().from(portalLinks).where(inArray(portalLinks.projectId, ids));
  const allItems = await db
    .select()
    .from(checklistItems)
    .where(inArray(checklistItems.projectId, ids))
    .orderBy(asc(checklistItems.sortOrder), asc(checklistItems.createdAt));
  const allMilestones = await db
    .select()
    .from(milestones)
    .where(inArray(milestones.projectId, ids))
    .orderBy(asc(milestones.sortOrder), asc(milestones.createdAt));
  const allInvoices = await db.select().from(invoices).where(inArray(invoices.projectId, ids));

  return rows
    .map((project) => {
      const items = allItems.filter((item) => item.projectId === project.id);
      const steps = allMilestones.filter((step) => step.projectId === project.id);
      const bills = allInvoices.filter((invoice) => invoice.projectId === project.id);
      const link = currentLink(allLinks.filter((entry) => entry.projectId === project.id));
      return {
        project,
        client: allClients.find((client) => client.id === project.clientId)!,
        link,
        linkState: link ? linkState(link, now) : ("none" as const),
        progress: computeProgress(items, steps),
        pending: project.status === "active" ? pendingClientActions(items, steps, bills) : [],
        steps: [...items.map((item) => item.status === "done"), ...steps.map((step) => step.status === "approved")],
      };
    })
    .reverse(); // newest first
}

export async function listClients(db: Db, agencyId: string): Promise<Client[]> {
  return db.select().from(clients).where(eq(clients.agencyId, agencyId)).orderBy(asc(clients.name));
}

// ---------------------------------------------------------------------------
// Creating projects

async function resolveClient(
  db: Db,
  agencyId: string,
  input: { clientId?: string; clientName?: string; contactEmail?: string },
): Promise<Client> {
  if (input.clientId) {
    const [existing] = await db
      .select()
      .from(clients)
      .where(and(eq(clients.id, input.clientId), eq(clients.agencyId, agencyId)));
    if (!existing) throw new ServiceError("notFound");
    return existing;
  }
  const name = input.clientName?.trim();
  if (!name) throw new ServiceError("invalidInput");
  const contactEmail = input.contactEmail?.trim() || null;
  if (contactEmail && !isEmail(contactEmail)) throw new ServiceError("invalidEmail");
  const [created] = await db.insert(clients).values({ agencyId, name, contactEmail }).returning();
  return created;
}

async function issueLink(db: Db, projectId: string, expiresAt: Date | null, now: Date): Promise<PortalLink> {
  // Revoking first keeps the "one live link per project" rule even if this is called twice.
  await db
    .update(portalLinks)
    .set({ revokedAt: now })
    .where(and(eq(portalLinks.projectId, projectId), isNull(portalLinks.revokedAt)));
  const [link] = await db
    .insert(portalLinks)
    .values({ projectId, token: generatePortalToken(), expiresAt, createdAt: now })
    .returning();
  return link;
}

export type CreateProjectInput = {
  projectName: string;
  templateKey: string;
  /** Language the template's checklist and milestone text is written in. */
  locale: Locale;
  clientId?: string;
  clientName?: string;
  contactEmail?: string;
  /** Total budget in minor units; split across the template's invoices. */
  budgetMinor?: number;
  currency?: string;
  /** Set only by `createSampleProject`. */
  isSample?: boolean;
};

/**
 * A sample never stands in the way of real work. It holds a portal slot like
 * any project, so on a full plan (Free has one slot) it is archived when a
 * real project is created, instead of the plan limit turning that project away.
 */
async function makeRoomForRealProject(db: Db, agency: Pick<Agency, "id" | "planTier">, now: Date): Promise<void> {
  if (canActivatePortal(agency.planTier, await countActivePortals(db, agency.id, now))) return;
  await db
    .update(projects)
    .set({ status: "archived" })
    .where(and(eq(projects.agencyId, agency.id), eq(projects.isSample, true), eq(projects.status, "active")));
}

export async function createProject(
  db: Db,
  agency: Pick<Agency, "id" | "planTier">,
  input: CreateProjectInput,
  now: Date = new Date(),
): Promise<{ project: Project; link: PortalLink }> {
  const name = input.projectName.trim();
  if (!name) throw new ServiceError("invalidInput");
  const template = input.templateKey === BLANK_TEMPLATE ? null : getTemplate(input.templateKey);
  if (template === undefined) throw new ServiceError("invalidInput");
  const currency = input.currency ?? "USD";
  if (!isCurrency(currency)) throw new ServiceError("invalidAmount");

  // Every project gets a portal, so the plan limit is enforced before anything is written.
  if (!input.isSample) await makeRoomForRealProject(db, agency, now);
  await assertPortalCapacity(db, agency, now);

  const client = await resolveClient(db, agency.id, input);
  const [project] = await db
    .insert(projects)
    .values({
      agencyId: agency.id,
      clientId: client.id,
      name,
      templateKey: template?.key ?? null,
      isSample: input.isSample ?? false,
      createdAt: now,
    })
    .returning();

  if (template) {
    const { locale } = input;
    if (template.checklist.length) {
      await db.insert(checklistItems).values(
        template.checklist.map((item, index) => ({
          projectId: project.id,
          title: item.title[locale],
          description: item.description[locale],
          type: item.type,
          sortOrder: index,
        })),
      );
    }
    if (template.milestones.length) {
      await db.insert(milestones).values(
        template.milestones.map((step, index) => ({
          projectId: project.id,
          title: step.title[locale],
          description: step.description[locale],
          sortOrder: index,
        })),
      );
    }
    if (template.invoices.length) {
      const amounts = splitBudget(
        input.budgetMinor ?? 0,
        template.invoices.map((invoice) => invoice.percent),
      );
      await db.insert(invoices).values(
        template.invoices.map((invoice, index) => ({
          projectId: project.id,
          label: invoice.label[locale],
          kind: invoice.kind,
          amountMinor: amounts[index],
          currency,
          sortOrder: index,
        })),
      );
    }
  }

  const link = await issueLink(db, project.id, null, now);
  await confirmPortalCapacity(db, agency, now, () => retireProject(db, project.id, link.id, now));
  return { project, link };
}

/** What the sample project is budgeted at, per currency, as typed into the budget field. */
const SAMPLE_BUDGET: Record<string, string> = { USD: "6000", KRW: "6000000", JPY: "600000" };

/**
 * The example project behind "Try a sample portal": a website project that is
 * already under way, so both the agency's page and the client's portal have
 * something to show. One written answer is in, the first milestone waits for
 * the client's approval, and the deposit is paid.
 *
 * An agency has at most one live sample: asking again returns the one it has.
 */
export async function createSampleProject(
  db: Db,
  agency: Pick<Agency, "id" | "planTier">,
  input: {
    locale: Locale;
    projectName: string;
    clientName: string;
    /** The client's answer to the first written question. */
    answer: string;
    /** The agency's note on the milestone put up for approval. */
    note: string;
  },
  now: Date = new Date(),
): Promise<{ project: Project; link: PortalLink | null; created: boolean }> {
  const [existing] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.agencyId, agency.id), eq(projects.isSample, true), eq(projects.status, "active")));
  if (existing) return { project: existing, link: await getCurrentLink(db, existing.id), created: false };

  const currency = defaultCurrency(input.locale);
  const { project, link } = await createProject(
    db,
    agency,
    {
      projectName: input.projectName,
      templateKey: "web",
      locale: input.locale,
      clientName: input.clientName,
      budgetMinor: parseAmountToMinor(SAMPLE_BUDGET[currency] ?? SAMPLE_BUDGET.USD, currency) ?? 0,
      currency,
      isSample: true,
    },
    now,
  );

  const [answered] = await db
    .select()
    .from(checklistItems)
    .where(and(eq(checklistItems.projectId, project.id), eq(checklistItems.type, "text")))
    .orderBy(asc(checklistItems.sortOrder))
    .limit(1);
  if (answered) {
    await db
      .update(checklistItems)
      .set({ status: "done", responseText: input.answer.trim().slice(0, 5000), completedAt: now })
      .where(eq(checklistItems.id, answered.id));
  }

  const [first] = await db.select().from(milestones).where(eq(milestones.projectId, project.id)).orderBy(asc(milestones.sortOrder)).limit(1);
  if (first) await saveMilestoneDeliverable(db, agency.id, first.id, { note: input.note, requestApproval: true });

  const [deposit] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.projectId, project.id), eq(invoices.kind, "deposit")))
    .orderBy(asc(invoices.sortOrder))
    .limit(1);
  if (deposit) await db.update(invoices).set({ status: "paid", paidAt: now }).where(eq(invoices.id, deposit.id));

  return { project, link, created: true };
}

/** Copies a project's checklist, milestones and invoice schedule into a new project with everything reset. */
export async function duplicateProject(
  db: Db,
  agency: Pick<Agency, "id" | "planTier">,
  sourceProjectId: string,
  input: { projectName: string; clientName?: string; contactEmail?: string },
  now: Date = new Date(),
): Promise<{ project: Project; link: PortalLink }> {
  const source = await getOwnedProject(db, agency.id, sourceProjectId);
  const name = input.projectName.trim();
  if (!name) throw new ServiceError("invalidInput");
  await assertPortalCapacity(db, agency, now);

  const client = input.clientName?.trim()
    ? await resolveClient(db, agency.id, { clientName: input.clientName, contactEmail: input.contactEmail })
    : await resolveClient(db, agency.id, { clientId: source.clientId });

  const bundle = await loadProjectBundle(db, source);
  const [project] = await db
    .insert(projects)
    .values({ agencyId: agency.id, clientId: client.id, name, templateKey: source.templateKey, createdAt: now })
    .returning();

  if (bundle.checklist.length) {
    await db.insert(checklistItems).values(
      bundle.checklist.map((item) => ({
        projectId: project.id,
        title: item.title,
        description: item.description,
        type: item.type,
        sortOrder: item.sortOrder,
      })),
    );
  }
  if (bundle.milestones.length) {
    await db.insert(milestones).values(
      bundle.milestones.map((step) => ({
        projectId: project.id,
        title: step.title,
        description: step.description,
        sortOrder: step.sortOrder,
      })),
    );
  }
  if (bundle.invoices.length) {
    await db.insert(invoices).values(
      bundle.invoices.map((invoice) => ({
        projectId: project.id,
        label: invoice.label,
        kind: invoice.kind,
        amountMinor: invoice.amountMinor,
        currency: invoice.currency,
        sortOrder: invoice.sortOrder,
      })),
    );
  }

  const link = await issueLink(db, project.id, null, now);
  await confirmPortalCapacity(db, agency, now, () => retireProject(db, project.id, link.id, now));
  return { project, link };
}

// ---------------------------------------------------------------------------
// Portal links

/** Replaces the project's link with a new one. The old URL stops working immediately. */
export async function reissuePortalLink(
  db: Db,
  agency: Pick<Agency, "id" | "planTier">,
  projectId: string,
  preset: ExpiryPreset = "never",
  now: Date = new Date(),
): Promise<PortalLink> {
  const project = await getOwnedProject(db, agency.id, projectId);
  const existing = await getCurrentLink(db, project.id);
  const occupiesSlot = project.status === "active" && existing !== null && isLinkActive(existing, now);
  // Swapping a live link is free; bringing a dead portal back to life needs a free slot.
  const takesSlot = !occupiesSlot && project.status === "active";
  if (takesSlot) await assertPortalCapacity(db, agency, now);
  const link = await issueLink(db, project.id, expiryFromPreset(preset, now), now);
  if (takesSlot) {
    await confirmPortalCapacity(db, agency, now, async () => {
      await db.update(portalLinks).set({ revokedAt: now }).where(eq(portalLinks.id, link.id));
    });
  }
  return link;
}

export async function revokePortalLink(db: Db, agencyId: string, projectId: string, now: Date = new Date()): Promise<void> {
  const project = await getOwnedProject(db, agencyId, projectId);
  await db
    .update(portalLinks)
    .set({ revokedAt: now })
    .where(and(eq(portalLinks.projectId, project.id), isNull(portalLinks.revokedAt)));
}

/** Changes when the live link expires. An expired or revoked link must be reissued instead. */
export async function setPortalExpiry(
  db: Db,
  agencyId: string,
  projectId: string,
  preset: ExpiryPreset,
  now: Date = new Date(),
): Promise<PortalLink> {
  const project = await getOwnedProject(db, agencyId, projectId);
  const link = await getCurrentLink(db, project.id);
  if (!link || !isLinkActive(link, now)) throw new ServiceError("linkInactive");
  const [updated] = await db
    .update(portalLinks)
    .set({ expiresAt: expiryFromPreset(preset, now) })
    .where(eq(portalLinks.id, link.id))
    .returning();
  return updated;
}

export async function archiveProject(db: Db, agencyId: string, projectId: string): Promise<void> {
  const project = await getOwnedProject(db, agencyId, projectId);
  await db.update(projects).set({ status: "archived" }).where(eq(projects.id, project.id));
}

export async function restoreProject(
  db: Db,
  agency: Pick<Agency, "id" | "planTier">,
  projectId: string,
  now: Date = new Date(),
): Promise<void> {
  const project = await getOwnedProject(db, agency.id, projectId);
  if (project.status === "active") return;
  const link = await getCurrentLink(db, project.id);
  const takesSlot = link !== null && isLinkActive(link, now);
  if (takesSlot) await assertPortalCapacity(db, agency, now);
  await db.update(projects).set({ status: "active" }).where(eq(projects.id, project.id));
  if (takesSlot) {
    await confirmPortalCapacity(db, agency, now, async () => {
      await db.update(projects).set({ status: "archived" }).where(eq(projects.id, project.id));
    });
  }
}

// ---------------------------------------------------------------------------
// Checklist (agency side)

export async function addChecklistItem(
  db: Db,
  agencyId: string,
  projectId: string,
  input: { title: string; description?: string; type: ChecklistType },
): Promise<ChecklistItem> {
  const project = await getOwnedProject(db, agencyId, projectId);
  const title = input.title.trim();
  if (!title) throw new ServiceError("invalidInput");
  const existing = await db.select({ sortOrder: checklistItems.sortOrder }).from(checklistItems).where(eq(checklistItems.projectId, project.id));
  const [item] = await db
    .insert(checklistItems)
    .values({
      projectId: project.id,
      title,
      description: input.description?.trim() || null,
      type: input.type,
      sortOrder: Math.max(-1, ...existing.map((row) => row.sortOrder)) + 1,
    })
    .returning();
  return item;
}

async function getOwnedChecklistItem(db: Db, agencyId: string, itemId: string): Promise<ChecklistItem> {
  const [row] = await db
    .select({ item: checklistItems })
    .from(checklistItems)
    .innerJoin(projects, eq(projects.id, checklistItems.projectId))
    .where(and(eq(checklistItems.id, itemId), eq(projects.agencyId, agencyId)));
  if (!row) throw new ServiceError("notFound");
  return row.item;
}

export async function deleteChecklistItem(db: Db, storage: FileStorage, agencyId: string, itemId: string): Promise<void> {
  const item = await getOwnedChecklistItem(db, agencyId, itemId);
  const files = await db.select().from(uploads).where(eq(uploads.checklistItemId, item.id));
  await db.delete(uploads).where(eq(uploads.checklistItemId, item.id));
  await db.delete(checklistItems).where(eq(checklistItems.id, item.id));
  await Promise.all(files.map((file) => storage.delete(file.storageKey)));
}

/** Sends an item back to the client, e.g. when the wrong file was uploaded. Earlier answers are kept. */
export async function reopenChecklistItem(db: Db, agencyId: string, itemId: string): Promise<void> {
  const item = await getOwnedChecklistItem(db, agencyId, itemId);
  await db.update(checklistItems).set({ status: "pending", completedAt: null }).where(eq(checklistItems.id, item.id));
}

// ---------------------------------------------------------------------------
// Milestones (agency side)

export async function addMilestone(
  db: Db,
  agencyId: string,
  projectId: string,
  input: { title: string; description?: string },
): Promise<Milestone> {
  const project = await getOwnedProject(db, agencyId, projectId);
  const title = input.title.trim();
  if (!title) throw new ServiceError("invalidInput");
  const existing = await db.select({ sortOrder: milestones.sortOrder }).from(milestones).where(eq(milestones.projectId, project.id));
  const [milestone] = await db
    .insert(milestones)
    .values({
      projectId: project.id,
      title,
      description: input.description?.trim() || null,
      sortOrder: Math.max(-1, ...existing.map((row) => row.sortOrder)) + 1,
    })
    .returning();
  return milestone;
}

async function getOwnedMilestone(db: Db, agencyId: string, milestoneId: string): Promise<Milestone> {
  const [row] = await db
    .select({ milestone: milestones })
    .from(milestones)
    .innerJoin(projects, eq(projects.id, milestones.projectId))
    .where(and(eq(milestones.id, milestoneId), eq(projects.agencyId, agencyId)));
  if (!row) throw new ServiceError("notFound");
  return row.milestone;
}

/**
 * Saves the deliverable link and note. With `requestApproval`, the milestone
 * also moves to `in_review`, which is what puts it in front of the client.
 */
export async function saveMilestoneDeliverable(
  db: Db,
  agencyId: string,
  milestoneId: string,
  input: { deliverableUrl?: string; note?: string; requestApproval?: boolean },
): Promise<Milestone> {
  const milestone = await getOwnedMilestone(db, agencyId, milestoneId);
  const rawUrl = input.deliverableUrl?.trim() ?? "";
  const deliverableUrl = rawUrl ? safeHttpUrl(rawUrl) : null;
  if (rawUrl && !deliverableUrl) throw new ServiceError("invalidUrl");
  const note = input.note?.trim() || null;

  if (input.requestApproval) {
    if (milestone.status === "approved") throw new ServiceError("invalidInput");
    if (!deliverableUrl && !note) throw new ServiceError("deliverableRequired");
  }

  const [updated] = await db
    .update(milestones)
    .set({ deliverableUrl, note, ...(input.requestApproval ? { status: "in_review" as const, decidedAt: null } : {}) })
    .where(eq(milestones.id, milestone.id))
    .returning();
  if (input.requestApproval) {
    await db.insert(milestoneFeedback).values({ milestoneId: milestone.id, action: "submitted" });
  }
  return updated;
}

export async function deleteMilestone(db: Db, agencyId: string, milestoneId: string): Promise<void> {
  const milestone = await getOwnedMilestone(db, agencyId, milestoneId);
  await db.delete(milestoneFeedback).where(eq(milestoneFeedback.milestoneId, milestone.id));
  await db.delete(milestones).where(eq(milestones.id, milestone.id));
}

// ---------------------------------------------------------------------------
// Invoices (agency side)

export type InvoiceInput = {
  label: string;
  kind: InvoiceKind;
  amountMinor: number | null;
  currency: string;
  status: InvoiceStatus;
  dueDate: Date | null;
  paymentUrl?: string;
};

function validateInvoice(input: InvoiceInput, now: Date) {
  const label = input.label.trim();
  if (!label) throw new ServiceError("invalidInput");
  if (input.amountMinor === null || input.amountMinor < 0 || !isCurrency(input.currency)) throw new ServiceError("invalidAmount");
  const rawUrl = input.paymentUrl?.trim() ?? "";
  const paymentUrl = rawUrl ? safeHttpUrl(rawUrl) : null;
  if (rawUrl && !paymentUrl) throw new ServiceError("invalidUrl");
  return {
    label,
    kind: input.kind,
    amountMinor: input.amountMinor,
    currency: input.currency,
    status: input.status,
    dueDate: input.dueDate,
    paymentUrl,
    paidAt: input.status === "paid" ? now : null,
  };
}

export async function addInvoice(
  db: Db,
  agencyId: string,
  projectId: string,
  input: InvoiceInput,
  now: Date = new Date(),
): Promise<Invoice> {
  const project = await getOwnedProject(db, agencyId, projectId);
  const values = validateInvoice(input, now);
  const existing = await db.select({ sortOrder: invoices.sortOrder }).from(invoices).where(eq(invoices.projectId, project.id));
  const [invoice] = await db
    .insert(invoices)
    .values({ ...values, projectId: project.id, sortOrder: Math.max(-1, ...existing.map((row) => row.sortOrder)) + 1 })
    .returning();
  return invoice;
}

async function getOwnedInvoice(db: Db, agencyId: string, invoiceId: string): Promise<Invoice> {
  const [row] = await db
    .select({ invoice: invoices })
    .from(invoices)
    .innerJoin(projects, eq(projects.id, invoices.projectId))
    .where(and(eq(invoices.id, invoiceId), eq(projects.agencyId, agencyId)));
  if (!row) throw new ServiceError("notFound");
  return row.invoice;
}

export async function updateInvoice(
  db: Db,
  agencyId: string,
  invoiceId: string,
  input: InvoiceInput,
  now: Date = new Date(),
): Promise<Invoice> {
  const invoice = await getOwnedInvoice(db, agencyId, invoiceId);
  const values = validateInvoice(input, now);
  const [updated] = await db
    .update(invoices)
    // Keep the original payment timestamp when an already-paid invoice is edited.
    .set({ ...values, paidAt: values.status === "paid" ? (invoice.paidAt ?? now) : null })
    .where(eq(invoices.id, invoice.id))
    .returning();
  return updated;
}

export async function deleteInvoice(db: Db, agencyId: string, invoiceId: string): Promise<void> {
  const invoice = await getOwnedInvoice(db, agencyId, invoiceId);
  await db.delete(invoices).where(eq(invoices.id, invoice.id));
}
