"use server";

import { getDb } from "@/db";
import { CHECKLIST_TYPES, INVOICE_KINDS, INVOICE_STATUSES, type ChecklistType, type InvoiceKind, type InvoiceStatus } from "@/db/schema";
import type { ActionState } from "@/lib/action-state";
import { requireUser } from "@/lib/auth/session";
import { isExpiryPreset } from "@/lib/portal-links";
import { runAction } from "@/lib/run-action";
import { updateAgencyProfile } from "@/lib/services/accounts";
import { ServiceError } from "@/lib/services/errors";
import {
  addChecklistItem,
  addInvoice,
  addMilestone,
  archiveProject,
  createProject,
  createSampleProject,
  deleteChecklistItem,
  deleteInvoice,
  deleteMilestone,
  duplicateProject,
  reissuePortalLink,
  reopenChecklistItem,
  restoreProject,
  revokePortalLink,
  saveMilestoneDeliverable,
  setPortalExpiry,
  updateInvoice,
  type InvoiceInput,
} from "@/lib/services/projects";
import { getStorage } from "@/lib/storage";
import { field, parseAmountToMinor } from "@/lib/validation";

// Every action re-reads the session: a server action is a public HTTP endpoint,
// so it cannot rely on the page that rendered its form having checked access.

function oneOf<T extends string>(value: string, allowed: readonly T[]): T {
  if (!(allowed as readonly string[]).includes(value)) throw new ServiceError("invalidInput");
  return value as T;
}

export async function createProjectAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async (_t, locale) => {
    const { agency } = await requireUser();
    const currency = field(formData, "currency", 3) || "USD";
    const budget = field(formData, "budget", 20);
    const budgetMinor = budget ? parseAmountToMinor(budget, currency) : 0;
    if (budgetMinor === null) throw new ServiceError("invalidAmount");

    const clientId = field(formData, "clientId", 64);
    const { project } = await createProject(await getDb(), agency, {
      projectName: field(formData, "projectName", 160),
      templateKey: field(formData, "templateKey", 40),
      locale,
      ...(clientId ? { clientId } : { clientName: field(formData, "clientName", 160), contactEmail: field(formData, "contactEmail", 254) }),
      budgetMinor,
      currency,
    });
    return { redirectTo: `/dashboard/projects/${project.id}` };
  });
}

/** "Try a sample portal" on the empty dashboard: one click, and the agency lands on a project that is already under way. */
export async function createSampleProjectAction(): Promise<ActionState> {
  return runAction(async (t, locale) => {
    const { agency } = await requireUser();
    const { project } = await createSampleProject(await getDb(), agency, {
      locale,
      projectName: t("sample.projectName"),
      clientName: t("sample.clientName"),
      answer: t("sample.answer"),
      note: t("sample.note"),
    });
    return { redirectTo: `/dashboard/projects/${project.id}` };
  });
}

export async function duplicateProjectAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { agency } = await requireUser();
    const { project } = await duplicateProject(await getDb(), agency, field(formData, "projectId", 64), {
      projectName: field(formData, "projectName", 160),
      clientName: field(formData, "clientName", 160),
    });
    return { redirectTo: `/dashboard/projects/${project.id}` };
  });
}

export async function archiveProjectAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { agency } = await requireUser();
    await archiveProject(await getDb(), agency.id, field(formData, "projectId", 64));
  });
}

export async function restoreProjectAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { agency } = await requireUser();
    await restoreProject(await getDb(), agency, field(formData, "projectId", 64));
  });
}

// --- Portal link ------------------------------------------------------------

export async function portalLinkAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async (t) => {
    const { agency } = await requireUser();
    const db = await getDb();
    const projectId = field(formData, "projectId", 64);
    const intent = field(formData, "intent", 20);
    const expiry = field(formData, "expiry", 10);
    const preset = isExpiryPreset(expiry) ? expiry : "never";

    if (intent === "reissue") {
      await reissuePortalLink(db, agency, projectId, preset);
      return { ok: t("ok.linkReissued") };
    }
    if (intent === "revoke") {
      await revokePortalLink(db, agency.id, projectId);
      return { ok: t("ok.linkRevoked") };
    }
    await setPortalExpiry(db, agency.id, projectId, preset);
    return { ok: t("ok.expiryUpdated") };
  });
}

// --- Checklist --------------------------------------------------------------

export async function addChecklistItemAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async (t) => {
    const { agency } = await requireUser();
    await addChecklistItem(await getDb(), agency.id, field(formData, "projectId", 64), {
      title: field(formData, "title", 200),
      description: field(formData, "description", 1000),
      type: oneOf<ChecklistType>(field(formData, "type", 20), CHECKLIST_TYPES),
    });
    return { ok: t("ok.itemAdded") };
  });
}

export async function checklistItemAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { agency } = await requireUser();
    const db = await getDb();
    const itemId = field(formData, "itemId", 64);
    if (field(formData, "intent", 20) === "delete") await deleteChecklistItem(db, getStorage(), agency.id, itemId);
    else await reopenChecklistItem(db, agency.id, itemId);
  });
}

// --- Milestones -------------------------------------------------------------

export async function addMilestoneAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async (t) => {
    const { agency } = await requireUser();
    await addMilestone(await getDb(), agency.id, field(formData, "projectId", 64), {
      title: field(formData, "title", 200),
      description: field(formData, "description", 1000),
    });
    return { ok: t("ok.milestoneAdded") };
  });
}

export async function milestoneAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async (t) => {
    const { agency } = await requireUser();
    const db = await getDb();
    const milestoneId = field(formData, "milestoneId", 64);
    const intent = field(formData, "intent", 20);
    if (intent === "delete") {
      await deleteMilestone(db, agency.id, milestoneId);
      return;
    }
    await saveMilestoneDeliverable(db, agency.id, milestoneId, {
      deliverableUrl: field(formData, "deliverableUrl", 2000),
      note: field(formData, "note", 5000),
      requestApproval: intent === "request",
    });
    return { ok: intent === "request" ? t("ok.approvalRequested") : t("ok.saved") };
  });
}

// --- Invoices ---------------------------------------------------------------

function readInvoice(formData: FormData): InvoiceInput {
  const currency = field(formData, "currency", 3) || "USD";
  const dueDate = field(formData, "dueDate", 10);
  return {
    label: field(formData, "label", 160),
    kind: oneOf<InvoiceKind>(field(formData, "kind", 20), INVOICE_KINDS),
    amountMinor: parseAmountToMinor(field(formData, "amount", 20) || "0", currency),
    currency,
    status: oneOf<InvoiceStatus>(field(formData, "status", 20), INVOICE_STATUSES),
    // <input type="date"> sends YYYY-MM-DD; stored as that day at midnight UTC.
    dueDate: /^\d{4}-\d{2}-\d{2}$/.test(dueDate) ? new Date(`${dueDate}T00:00:00Z`) : null,
    paymentUrl: field(formData, "paymentUrl", 2000),
  };
}

export async function addInvoiceAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async (t) => {
    const { agency } = await requireUser();
    await addInvoice(await getDb(), agency.id, field(formData, "projectId", 64), readInvoice(formData));
    return { ok: t("ok.invoiceAdded") };
  });
}

export async function invoiceAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async (t) => {
    const { agency } = await requireUser();
    const db = await getDb();
    const invoiceId = field(formData, "invoiceId", 64);
    if (field(formData, "intent", 20) === "delete") {
      await deleteInvoice(db, agency.id, invoiceId);
      return;
    }
    await updateInvoice(db, agency.id, invoiceId, readInvoice(formData));
    return { ok: t("ok.saved") };
  });
}

// --- Settings ---------------------------------------------------------------

export async function updateSettingsAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async (t) => {
    const { agency } = await requireUser();
    await updateAgencyProfile(await getDb(), agency, {
      name: field(formData, "name", 120),
      logoUrl: field(formData, "logoUrl", 2000),
      brandColor: field(formData, "brandColor", 7),
    });
    return { ok: t("ok.saved") };
  });
}
