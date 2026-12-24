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
 * Applies a verified billing event to the agency's plan. Safe to call more
 * than once with the same event: the delivery is recorded and replays are skipped.
 */
export async function applyBillingEvent(db: Db, event: BillingEvent): Promise<ApplyResult> {
  const [seen] = await db
    .select({ id: billingEvents.id })
    .from(billingEvents)
    .where(and(eq(billingEvents.provider, event.provider), eq(billingEvents.eventId, event.eventId)));
  if (seen) return { status: "duplicate" };

  const record = (agencyId: string | null) =>
    db
      .insert(billingEvents)
      .values({ provider: event.provider, eventId: event.eventId, type: event.type, agencyId })
      .onConflictDoNothing();

  if (event.action === "ignore") {
    await record(null);
    return { status: "ignored" };
  }

  const agency = await findAgency(db, event);
  if (!agency) {
    await record(null);
    return { status: "unmatched", reason: "agency" };
  }

  if (event.action === "cancel") {
    // Only the subscription we have on file can cancel the plan, so a stale
    // subscription ending does not downgrade an agency that has since resubscribed.
    const isCurrent = !agency.billingSubscriptionId || !event.subscriptionId || agency.billingSubscriptionId === event.subscriptionId;
    if (!isCurrent) {
      await record(agency.id);
      return { status: "ignored" };
    }
    await db.update(agencies).set({ planTier: "free", billingSubscriptionId: null }).where(eq(agencies.id, agency.id));
    await record(agency.id);
    return { status: "applied", agencyId: agency.id, planTier: "free" };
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
    await record(agency.id);
    return { status: "unmatched", reason: "plan" };
  }
  await db
    .update(agencies)
    .set({ ...billingLink, planTier: event.planTier })
    .where(eq(agencies.id, agency.id));
  await record(agency.id);
  return { status: "applied", agencyId: agency.id, planTier: event.planTier };
}
