"use server";

import { getDb, type Db } from "@/db";
import type { Project } from "@/db/schema";
import type { ActionState } from "@/lib/action-state";
import { runAction } from "@/lib/run-action";
import { ServiceError } from "@/lib/services/errors";
import { approveMilestone, confirmItem, requestRevision, resolvePortal, submitTextItem, uploadItemFile } from "@/lib/services/portal";
import { getStorage, MAX_UPLOAD_BYTES } from "@/lib/storage";
import { field } from "@/lib/validation";

/**
 * The token posted with each form is the client's only credential, so it is
 * checked again on every action. A link revoked a second ago stops working here.
 */
async function authorize(formData: FormData): Promise<{ db: Db; project: Project }> {
  const db = await getDb();
  const access = await resolvePortal(db, field(formData, "token", 64));
  if (!access.ok) throw new ServiceError("linkInactive");
  return { db, project: access.project };
}

export async function checklistItemPortalAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async (t) => {
    const { db, project } = await authorize(formData);
    const itemId = field(formData, "itemId", 64);
    const intent = field(formData, "intent", 20);

    if (intent === "text") {
      await submitTextItem(db, project.id, itemId, field(formData, "answer", 5000));
      return { ok: t("ok.answerSaved") };
    }
    if (intent === "upload") {
      const file = formData.get("file");
      if (!(file instanceof File) || file.size === 0) throw new ServiceError("fileMissing");
      // Checked before reading the body into memory.
      if (file.size > MAX_UPLOAD_BYTES) throw new ServiceError("fileTooLarge");
      await uploadItemFile(db, getStorage(), project.id, itemId, {
        name: file.name,
        type: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
      });
      return { ok: t("ok.uploaded") };
    }
    await confirmItem(db, project.id, itemId);
  });
}

export async function milestoneDecisionAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { db, project } = await authorize(formData);
    const milestoneId = field(formData, "milestoneId", 64);
    if (field(formData, "intent", 20) === "approve") await approveMilestone(db, project.id, milestoneId);
    else await requestRevision(db, project.id, milestoneId, field(formData, "comment", 5000));
  });
}
