import type { BillingProvider, PlanTier } from "@/db/schema";
import { isPlanTier } from "@/lib/plans";

/**
 * Provider payloads reduced to the one thing the app cares about:
 * which agency should be on which plan.
 */
export type BillingEvent = {
  provider: BillingProvider;
  eventId: string;
  type: string;
  /** `activate` sets the plan, `cancel` returns the agency to Free, `ignore` is acknowledged and dropped. */
  action: "activate" | "cancel" | "ignore";
  /** Our agency id, when the provider echoes it back (checkout metadata or client reference). */
  agencyId: string | null;
  customerId: string | null;
  subscriptionId: string | null;
  planTier: PlanTier | null;
};

type Env = Record<string, string | undefined>;
type Json = Record<string, unknown>;

const asRecord = (value: unknown): Json => (value && typeof value === "object" ? (value as Json) : {});
const asString = (value: unknown): string | null => (typeof value === "string" && value.length > 0 ? value : null);
/** Providers send related objects either expanded (`{ id }`) or as a bare id. */
const idOf = (value: unknown): string | null => asString(value) ?? asString(asRecord(value).id);

/** The env variables naming each provider's Pro and Agency product (Stripe: price) ids. */
export const PRODUCT_ID_ENV: Record<BillingProvider, [pro: string, agency: string]> = {
  stripe: ["STRIPE_PRICE_PRO", "STRIPE_PRICE_AGENCY"],
  polar: ["POLAR_PRODUCT_PRO", "POLAR_PRODUCT_AGENCY"],
  creem: ["CREEM_PRODUCT_PRO", "CREEM_PRODUCT_AGENCY"],
};

/** Maps a provider's product/price id to a plan using the ids configured in the environment. */
export function tierForProduct(provider: BillingProvider, productId: string | null, env: Env = process.env): PlanTier | null {
  if (!productId) return null;
  const [proKey, agencyKey] = PRODUCT_ID_ENV[provider];
  if (env[proKey] && env[proKey] === productId) return "pro";
  if (env[agencyKey] && env[agencyKey] === productId) return "agency";
  return null;
}

/**
 * The plan an event pays for. When product ids are configured for the provider,
 * only the product that was actually bought counts. `metadata.plan_tier` is a
 * fallback for setups without product ids, and a weak one: on a Creem payment
 * link the metadata is part of a URL the buyer can edit, so it must never
 * outrank what was paid for.
 */
function resolveTier(provider: BillingProvider, productId: string | null, metadata: Json, env: Env): PlanTier | null {
  const fromProduct = tierForProduct(provider, productId, env);
  if (fromProduct) return fromProduct;
  if (PRODUCT_ID_ENV[provider].some((key) => env[key]?.trim())) return null;
  return isPlanTier(metadata.plan_tier) && metadata.plan_tier !== "free" ? metadata.plan_tier : null;
}

const ACTIVE_STATUSES = new Set(["active", "trialing"]);
const ENDED_STATUSES = new Set(["canceled", "unpaid", "incomplete_expired", "revoked", "expired"]);

function actionForStatus(status: string | null): BillingEvent["action"] {
  if (status && ACTIVE_STATUSES.has(status)) return "activate";
  if (status && ENDED_STATUSES.has(status)) return "cancel";
  return "ignore"; // e.g. past_due: keep the current plan while the provider retries payment
}

function parseStripe(payload: Json, env: Env): BillingEvent | null {
  const eventId = asString(payload.id);
  const type = asString(payload.type);
  if (!eventId || !type) return null;
  const object = asRecord(asRecord(payload.data).object);
  const metadata = asRecord(object.metadata);
  const base = { provider: "stripe" as const, eventId, type };

  if (type === "checkout.session.completed") {
    // Payment Links pass our agency id through `client_reference_id`.
    return {
      ...base,
      action: object.mode === "subscription" || object.subscription ? "activate" : "ignore",
      agencyId: asString(object.client_reference_id) ?? asString(metadata.agency_id),
      customerId: idOf(object.customer),
      subscriptionId: idOf(object.subscription),
      planTier: resolveTier("stripe", null, metadata, env),
    };
  }
  if (type.startsWith("customer.subscription.")) {
    const firstItem = asRecord((asRecord(object.items).data as unknown[] | undefined)?.[0]);
    return {
      ...base,
      action: type === "customer.subscription.deleted" ? "cancel" : actionForStatus(asString(object.status)),
      agencyId: asString(metadata.agency_id),
      customerId: idOf(object.customer),
      subscriptionId: asString(object.id),
      planTier: resolveTier("stripe", idOf(firstItem.price), metadata, env),
    };
  }
  return { ...base, action: "ignore", agencyId: null, customerId: null, subscriptionId: null, planTier: null };
}

function parsePolar(payload: Json, env: Env, deliveryId: string | null): BillingEvent | null {
  const type = asString(payload.type);
  // Polar's event id is the `webhook-id` header, stable across retries.
  if (!type || !deliveryId) return null;
  const data = asRecord(payload.data);
  const metadata = asRecord(data.metadata);
  const base = { provider: "polar" as const, eventId: deliveryId, type };

  if (!type.startsWith("subscription.")) {
    return { ...base, action: "ignore", agencyId: null, customerId: null, subscriptionId: null, planTier: null };
  }
  let action: BillingEvent["action"];
  if (type === "subscription.revoked") action = "cancel";
  // `subscription.canceled` only schedules the end; access continues until `subscription.revoked`.
  else if (type === "subscription.canceled") action = "ignore";
  else action = actionForStatus(asString(data.status));

  return {
    ...base,
    action,
    // `agency_id` when the checkout was created through the API with our metadata. A checkout link
    // can only carry `reference_id`, which Polar stores in the metadata (its SDK adapters write
    // `referenceId`). Last, the customer's external id, for stores that set it to our agency id.
    agencyId:
      asString(metadata.agency_id) ??
      asString(metadata.reference_id) ??
      asString(metadata.referenceId) ??
      asString(asRecord(data.customer).external_id) ??
      asString(data.external_customer_id) ??
      asString(data.customer_external_id),
    customerId: asString(data.customer_id) ?? idOf(data.customer),
    subscriptionId: asString(data.id),
    planTier: resolveTier("polar", asString(data.product_id) ?? idOf(data.product), metadata, env),
  };
}

function parseCreem(payload: Json, env: Env): BillingEvent | null {
  const eventId = asString(payload.id);
  const type = asString(payload.eventType);
  if (!eventId || !type) return null;
  const object = asRecord(payload.object);
  const base = { provider: "creem" as const, eventId, type };

  if (type === "checkout.completed") {
    const subscription = asRecord(object.subscription);
    const metadata = { ...asRecord(subscription.metadata), ...asRecord(object.metadata) };
    return {
      ...base,
      action: idOf(object.subscription) ? "activate" : "ignore",
      agencyId: asString(metadata.agency_id),
      customerId: idOf(object.customer),
      subscriptionId: idOf(object.subscription),
      planTier: resolveTier("creem", idOf(object.product), metadata, env),
    };
  }
  if (type.startsWith("subscription.")) {
    const metadata = asRecord(object.metadata);
    const activating = ["subscription.active", "subscription.paid", "subscription.trialing", "subscription.update"];
    const ending = ["subscription.canceled", "subscription.expired"];
    return {
      ...base,
      action: activating.includes(type) ? "activate" : ending.includes(type) ? "cancel" : "ignore",
      agencyId: asString(metadata.agency_id),
      customerId: idOf(object.customer),
      subscriptionId: asString(object.id),
      planTier: resolveTier("creem", idOf(object.product), metadata, env),
    };
  }
  return { ...base, action: "ignore", agencyId: null, customerId: null, subscriptionId: null, planTier: null };
}

/** Returns null when the payload is not a recognisable event for the provider. */
export function normalizeBillingEvent(
  provider: BillingProvider,
  payload: unknown,
  options: { env?: Env; deliveryId?: string | null } = {},
): BillingEvent | null {
  const env = options.env ?? process.env;
  const record = asRecord(payload);
  if (provider === "stripe") return parseStripe(record, env);
  if (provider === "polar") return parsePolar(record, env, options.deliveryId ?? null);
  return parseCreem(record, env);
}
