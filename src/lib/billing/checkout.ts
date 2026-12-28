import { BILLING_PROVIDERS, type BillingProvider } from "@/db/schema";
import type { PaidTier } from "@/lib/plans";
import { safeHttpUrl } from "@/lib/validation";
import { WEBHOOK_SECRET_ENV } from "./signature";

type Env = Record<string, string | undefined>;
export type { PaidTier };

export const CHECKOUT_URL_ENV: Record<PaidTier, string> = { pro: "CHECKOUT_URL_PRO", agency: "CHECKOUT_URL_AGENCY" };

export function isBillingProvider(value: unknown): value is BillingProvider {
  return typeof value === "string" && (BILLING_PROVIDERS as readonly string[]).includes(value);
}

const HOSTS: [suffix: string, provider: BillingProvider][] = [
  ["creem.io", "creem"],
  ["polar.sh", "polar"],
  ["stripe.com", "stripe"],
];

/**
 * Which provider a hosted checkout link belongs to. Each one echoes our agency
 * id back through a different query parameter, so a wrong guess means a paid
 * checkout whose webhook cannot be matched to an agency.
 *
 * BILLING_PROVIDER decides when set. Otherwise the link's host does, then the
 * only provider with a webhook secret configured, then Stripe.
 */
export function resolveCheckoutProvider(checkout: URL | null, env: Env = process.env): BillingProvider {
  const explicit = env.BILLING_PROVIDER?.trim().toLowerCase();
  if (isBillingProvider(explicit)) return explicit;
  const host = checkout?.hostname.toLowerCase() ?? "";
  const byHost = HOSTS.find(([suffix]) => host === suffix || host.endsWith(`.${suffix}`));
  if (byHost) return byHost[1];
  const configured = BILLING_PROVIDERS.filter((provider) => env[WEBHOOK_SECRET_ENV[provider]]?.trim());
  return configured.length === 1 ? configured[0] : "stripe";
}

const PROVIDER_LABELS: Record<BillingProvider, string> = { creem: "Creem", polar: "Polar", stripe: "Stripe" };

/**
 * The payment provider named next to the prices. It follows the configured
 * checkout links, and says Creem, the documented setup, while none is set.
 */
export function checkoutProviderLabel(env: Env = process.env): string {
  const link = Object.values(CHECKOUT_URL_ENV)
    .map((name) => safeHttpUrl(env[name]?.trim() ?? ""))
    .find(Boolean);
  if (!link && !isBillingProvider(env.BILLING_PROVIDER?.trim().toLowerCase())) return PROVIDER_LABELS.creem;
  return PROVIDER_LABELS[resolveCheckoutProvider(link ? new URL(link) : null, env)];
}

/**
 * The hosted checkout page for a plan, with the agency attached in the way the
 * provider hands back to the webhook (see `normalizeBillingEvent`):
 *
 * - Creem payment links copy `metadata[key]` into the checkout and its subscription.
 * - Polar checkout links store `reference_id` in the checkout's metadata, copied to the subscription.
 * - Stripe Payment Links return `client_reference_id` on the checkout session.
 *
 * Returns null when no usable link is configured for the plan.
 */
export function checkoutUrl(tier: PaidTier, agency: { id: string; email: string }, env: Env = process.env): string | null {
  const base = safeHttpUrl(env[CHECKOUT_URL_ENV[tier]]?.trim() ?? "");
  if (!base) return null;
  const url = new URL(base);
  const provider = resolveCheckoutProvider(url, env);

  if (provider === "creem") {
    url.searchParams.set("metadata[agency_id]", agency.id);
    url.searchParams.set("metadata[plan_tier]", tier);
    // Creem documents no query parameter for prefilling the email on a payment link.
  } else if (provider === "polar") {
    url.searchParams.set("reference_id", agency.id);
    url.searchParams.set("customer_email", agency.email);
  } else {
    url.searchParams.set("client_reference_id", agency.id);
    url.searchParams.set("prefilled_email", agency.email);
  }
  return url.toString();
}
