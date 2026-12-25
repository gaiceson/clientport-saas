import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db";
import {
  agencies,
  checklistItems,
  milestoneFeedback,
  milestones,
  portalLinks,
  projects,
  uploads,
  type Agency,
  type ChecklistItem,
  type Milestone,
  type PortalLink,
  type Project,
  type Upload,
} from "@/db/schema";
import { linkState, TOKEN_PATTERN } from "@/lib/portal-links";
import {
  MAX_PROJECT_UPLOAD_BYTES,
  MAX_PROJECT_UPLOADS,
  MAX_UPLOAD_BYTES,
  MAX_UPLOADS_PER_ITEM,
  sanitizeFileName,
  type FileStorage,
} from "@/lib/storage";
import { ServiceError } from "./errors";

export type PortalAccess =
  | { ok: true; project: Project; agency: Agency; link: PortalLink }
  /** `agencyName` is present when the token was once valid, so the page can say who to ask for a new link. */
  | { ok: false; reason: "not_found" | "expired" | "revoked" | "archived"; agencyName?: string };

/**
 * The portal's only authentication step: a token maps to exactly one project.
 * Every portal read and write goes through this, so a revoked or expired link
 * loses access on its very next request.
 */
export async function resolvePortal(db: Db, token: string, now: Date = new Date()): Promise<PortalAccess> {
  if (!TOKEN_PATTERN.test(token)) return { ok: false, reason: "not_found" };
  const [row] = await db
    .select({ link: portalLinks, project: projects, agency: agencies })
    .from(portalLinks)
    .innerJoin(projects, eq(projects.id, portalLinks.projectId))
    .innerJoin(agencies, eq(agencies.id, projects.agencyId))
    .where(eq(portalLinks.token, token));
  if (!row) return { ok: false, reason: "not_found" };

  const state = linkState(row.link, now);
  if (state !== "active") return { ok: false, reason: state, agencyName: row.agency.name };
  if (row.project.status !== "active") return { ok: false, reason: "archived", agencyName: row.agency.name };
  return { ok: true, project: row.project, agency: row.agency, link: row.link };
}

/** Scoped to the project the token resolved to, so one client can never touch another project's items. */
async function getProjectItem(db: Db, projectId: string, itemId: string): Promise<ChecklistItem> {
  const [item] = await db
    .select()
    .from(checklistItems)
    .where(and(eq(checklistItems.id, itemId), eq(checklistItems.projectId, projectId)));
  if (!item) throw new ServiceError("notFound");
  return item;
}

async function markDone(db: Db, itemId: string, now: Date, responseText?: string): Promise<ChecklistItem> {
  const [updated] = await db
    .update(checklistItems)
    .set({ status: "done", completedAt: now, ...(responseText === undefined ? {} : { responseText }) })
    .where(eq(checklistItems.id, itemId))
    .returning();
  return updated;
}

export async function submitTextItem(
  db: Db,
  projectId: string,
  itemId: string,
  text: string,
  now: Date = new Date(),
): Promise<ChecklistItem> {
  const item = await getProjectItem(db, projectId, itemId);
  if (item.type !== "text") throw new ServiceError("wrongItemType");
  const answer = text.trim();
  if (!answer) throw new ServiceError("invalidInput");
  return markDone(db, item.id, now, answer.slice(0, 5000));
}

export async function confirmItem(db: Db, projectId: string, itemId: string, now: Date = new Date()): Promise<ChecklistItem> {
  const item = await getProjectItem(db, projectId, itemId);
  if (item.type !== "confirm") throw new ServiceError("wrongItemType");
  return markDone(db, item.id, now);
}

export async function uploadItemFile(
  db: Db,
  storage: FileStorage,
  projectId: string,
  itemId: string,
  file: { name: string; type: string; bytes: Uint8Array },
  now: Date = new Date(),
): Promise<Upload> {
  const item = await getProjectItem(db, projectId, itemId);
  if (item.type !== "file") throw new ServiceError("wrongItemType");
  if (file.bytes.byteLength === 0) throw new ServiceError("fileMissing");
  if (file.bytes.byteLength > MAX_UPLOAD_BYTES) throw new ServiceError("fileTooLarge");

  // Anyone holding the link can upload, so what one project may store is bounded. The item keeps
  // its newest files; the ones this upload pushes out do not count against the project.
  const existing = await db
    .select({ id: uploads.id, checklistItemId: uploads.checklistItemId, size: uploads.size, storageKey: uploads.storageKey })
    .from(uploads)
    .where(eq(uploads.projectId, projectId))
    .orderBy(asc(uploads.createdAt), asc(uploads.id));
  const forItem = existing.filter((row) => row.checklistItemId === item.id);
  const replaced = forItem.slice(0, Math.max(0, forItem.length - (MAX_UPLOADS_PER_ITEM - 1)));
  const kept = existing.filter((row) => !replaced.includes(row));
  const totalBytes = kept.reduce((sum, row) => sum + row.size, file.bytes.byteLength);
  if (kept.length + 1 > MAX_PROJECT_UPLOADS || totalBytes > MAX_PROJECT_UPLOAD_BYTES) {
    throw new ServiceError("uploadLimit", { files: MAX_PROJECT_UPLOADS, megabytes: MAX_PROJECT_UPLOAD_BYTES / (1024 * 1024) });
  }

  // The key is generated here; nothing from the client ends up in the storage path.
  const storageKey = `${projectId}/${crypto.randomUUID()}`;
  await storage.put(storageKey, file.bytes);
  const [upload] = await db
    .insert(uploads)
    .values({
      projectId,
      checklistItemId: item.id,
      fileName: sanitizeFileName(file.name),
      mimeType: file.type || "application/octet-stream",
      size: file.bytes.byteLength,
      storageKey,
      createdAt: now,
    })
    .returning();
  await markDone(db, item.id, now);

  if (replaced.length) {
    await db.delete(uploads).where(
      inArray(
        uploads.id,
        replaced.map((row) => row.id),
      ),
    );
    // The rows are gone, so a failed delete only leaves an unreferenced object behind. It must not fail the upload.
    const results = await Promise.allSettled(replaced.map((row) => storage.delete(row.storageKey)));
    for (const result of results) {
      if (result.status === "rejected") console.error("[uploads] could not delete a replaced file from storage", result.reason);
    }
  }
  return upload;
}

async function getReviewableMilestone(db: Db, projectId: string, milestoneId: string): Promise<Milestone> {
  const [milestone] = await db
    .select()
    .from(milestones)
    .where(and(eq(milestones.id, milestoneId), eq(milestones.projectId, projectId)));
  if (!milestone) throw new ServiceError("notFound");
  // Only a milestone the agency has put up for review can be decided on.
  if (milestone.status !== "in_review") throw new ServiceError("notAwaitingApproval");
  return milestone;
}

export async function approveMilestone(db: Db, projectId: string, milestoneId: string, now: Date = new Date()): Promise<Milestone> {
  const milestone = await getReviewableMilestone(db, projectId, milestoneId);
  const [updated] = await db
    .update(milestones)
    .set({ status: "approved", decidedAt: now })
    .where(eq(milestones.id, milestone.id))
    .returning();
  await db.insert(milestoneFeedback).values({ milestoneId: milestone.id, action: "approved", createdAt: now });
  return updated;
}

export async function requestRevision(
  db: Db,
  projectId: string,
  milestoneId: string,
  comment: string,
  now: Date = new Date(),
): Promise<Milestone> {
  const milestone = await getReviewableMilestone(db, projectId, milestoneId);
  const body = comment.trim();
  if (!body) throw new ServiceError("commentRequired");
  const [updated] = await db
    .update(milestones)
    .set({ status: "revision_requested", decidedAt: now })
    .where(eq(milestones.id, milestone.id))
    .returning();
  await db
    .insert(milestoneFeedback)
    .values({ milestoneId: milestone.id, action: "revision_requested", comment: body.slice(0, 5000), createdAt: now });
  return updated;
}

/** Looks up an upload for download. `projectId` scopes portal access; `agencyId` scopes dashboard access. */
export async function findUpload(
  db: Db,
  uploadId: string,
  scope: { projectId: string } | { agencyId: string },
): Promise<Upload | null> {
  const [row] = await db
    .select({ upload: uploads, agencyId: projects.agencyId })
    .from(uploads)
    .innerJoin(projects, eq(projects.id, uploads.projectId))
    .where(eq(uploads.id, uploadId));
  if (!row) return null;
  const allowed = "projectId" in scope ? row.upload.projectId === scope.projectId : row.agencyId === scope.agencyId;
  return allowed ? row.upload : null;
}
