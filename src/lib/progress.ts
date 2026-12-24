import type { ChecklistItem, Invoice, Milestone } from "@/db/schema";

type ChecklistLike = Pick<ChecklistItem, "id" | "title" | "status">;
type MilestoneLike = Pick<Milestone, "id" | "title" | "status">;
type InvoiceLike = Pick<Invoice, "id" | "label" | "status">;

export type Progress = {
  /** Checklist items the client has completed. */
  onboarding: { done: number; total: number; percent: number };
  /** Milestones the client has approved. */
  delivery: { done: number; total: number; percent: number };
  /** Every step counts equally: one checklist item or one milestone is one step. */
  overall: { done: number; total: number; percent: number };
};

function ratio(done: number, total: number) {
  return { done, total, percent: total === 0 ? 0 : Math.round((done / total) * 100) };
}

export function computeProgress(checklist: ChecklistLike[], milestones: MilestoneLike[]): Progress {
  const itemsDone = checklist.filter((item) => item.status === "done").length;
  const milestonesDone = milestones.filter((m) => m.status === "approved").length;
  return {
    onboarding: ratio(itemsDone, checklist.length),
    delivery: ratio(milestonesDone, milestones.length),
    overall: ratio(itemsDone + milestonesDone, checklist.length + milestones.length),
  };
}

export type PendingAction =
  | { kind: "checklist"; id: string; title: string }
  | { kind: "approval"; id: string; title: string }
  | { kind: "payment"; id: string; title: string };

/** Everything the agency is waiting on the client for, in the order the client meets it. */
export function pendingClientActions(
  checklist: ChecklistLike[],
  milestones: MilestoneLike[],
  invoices: InvoiceLike[],
): PendingAction[] {
  return [
    ...checklist
      .filter((item) => item.status === "pending")
      .map((item) => ({ kind: "checklist" as const, id: item.id, title: item.title })),
    ...milestones
      .filter((m) => m.status === "in_review")
      .map((m) => ({ kind: "approval" as const, id: m.id, title: m.title })),
    ...invoices
      .filter((invoice) => invoice.status === "due")
      .map((invoice) => ({ kind: "payment" as const, id: invoice.id, title: invoice.label })),
  ];
}

/** A `due` invoice whose due date has passed. Derived, never stored. */
export function isOverdue(invoice: Pick<Invoice, "status" | "dueDate">, now: Date = new Date()): boolean {
  return invoice.status === "due" && invoice.dueDate !== null && invoice.dueDate.getTime() < now.getTime();
}
