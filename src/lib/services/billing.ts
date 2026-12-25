import { and, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { agencies, billingEvents, type Agency, type PlanTier } from "@/db/schema";
import type { BillingEvent } from "@/lib/billing/events";

export type ApplyResult =
  | { status: "applied"; agencyId: string; planTier: PlanTier }
  | { status: "duplicate" }
  | { status: "ignored" }
  /** A valid event that could not be tied to an agency or a plan. Acknowledged so the provider stops retrying. */
  | { status: "unmatched"; reason: "agency" | "plan" };

async function findAgency(db: Db, event: BillingEvent): Promise<Agency | null> {
  if (event.agencyId) {
    const [byId] = await db.select().from(agencies).where(eq(agencies.id, event.agencyId));
    if (byId) return byId;
  }
  // Later lifecycle events may not carry our metadata; fall back to the ids stored at checkout.
  if (event.subscriptionId) {
    const [bySubscription] = await db
      .select()
      .from(agencies)
      .where(and(eq(agencies.billingProvider, event.provider), eq(agencies.billingSubscriptionId, event.subscriptionId)));
    if (bySubscription) return bySubscription;
  }
  if (event.customerId) {
    const [byCustomer] = await db
      .select()
      .from(agencies)
      .where(and(eq(agencies.billingProvider, event.provider), eq(agencies.billingCustomerId, event.customerId)));
    if (byCustomer) return byCustomer;
  }
  return null;
}

/**
 * Applies a verified billing event to the agency's plan, exactly once per delivery.
 *
 * The delivery is claimed first, by inserting its (provider, event id) row: the
 * unique index lets only one insert succeed, so two copies of the same event
 * arriving together cannot both be applied. Nothing is read before the claim.
 */
export async function applyBillingEvent(db: Db, event: BillingEvent): Promise<ApplyResult> {
  const [claim] = await db
    .insert(billingEvents)
    .values({ provider: event.provider, eventId: event.eventId, type: event.type, agencyId: null })
    .onConflictDoNothing()
    .returning({ id: billingEvents.id });
  if (!claim) return { status: "duplicate" };

  try {
    const { result, agencyId } = await applyClaimedEvent(db, event);
    if (agencyId) await db.update(billingEvents).set({ agencyId }).where(eq(billingEvents.id, claim.id));
    return result;
  } catch (error) {
    // Give the claim back, so the provider's retry is processed instead of being skipped as a duplicate.
    await db.delete(billingEvents).where(eq(billingEvents.id, claim.id));
    throw error;
  }
}

async function applyClaimedEvent(db: Db, event: BillingEvent): Promise<{ result: ApplyResult; agencyId: string | null }> {
  if (event.action === "ignore") return { result: { status: "ignored" }, agencyId: null };

  const agency = await findAgency(db, event);
  if (!agency) return { result: { status: "unmatched", reason: "agency" }, agencyId: null };

  if (event.action === "cancel") {
    // Only the subscription we have on file can cancel the plan, so a stale
    // subscription ending does not downgrade an agency that has since resubscribed.
    const isCurrent = !agency.billingSubscriptionId || !event.subscriptionId || agency.billingSubscriptionId === event.subscriptionId;
    if (!isCurrent) return { result: { status: "ignored" }, agencyId: agency.id };
    await db.update(agencies).set({ planTier: "free", billingSubscriptionId: null }).where(eq(agencies.id, agency.id));
    return { result: { status: "applied", agencyId: agency.id, planTier: "free" }, agencyId: agency.id };
  }

  // activate
  const billingLink = {
    billingProvider: event.provider,
    billingCustomerId: event.customerId ?? agency.billingCustomerId,
    billingSubscriptionId: event.subscriptionId ?? agency.billingSubscriptionId,
  };
  if (!event.planTier) {
    // e.g. a Stripe checkout session, which does not name the price. Remember the
    // customer/subscription so the subscription event that follows can be matched.
    await db.update(agencies).set(billingLink).where(eq(agencies.id, agency.id));
    return { result: { status: "unmatched", reason: "plan" }, agencyId: agency.id };
  }
  await db
    .update(agencies)
    .set({ ...billingLink, planTier: event.planTier })
    .where(eq(agencies.id, agency.id));
  return { result: { status: "applied", agencyId: agency.id, planTier: event.planTier }, agencyId: agency.id };
}
