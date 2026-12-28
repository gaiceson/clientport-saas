import { resolveDriver } from "@/db";
import { BILLING_PROVIDERS, type BillingProvider, type PlanTier } from "@/db/schema";
import { oauthConfigWarnings } from "@/lib/auth/oauth";
import { CHECKOUT_URL_ENV, isBillingProvider, resolveCheckoutProvider, type PaidTier } from "@/lib/billing/checkout";
import { PRODUCT_ID_ENV } from "@/lib/billing/events";
import { WEBHOOK_SECRET_ENV } from "@/lib/billing/signature";
import { resolveStorageDriver, s3ConfigFromEnv } from "@/lib/storage";
import { safeHttpUrl } from "@/lib/validation";

type Env = Record<string, string | undefined>;

/** Public signup is open unless ALLOW_SIGNUP is false (also accepted: 0, no, off). Accounts then come from `npm run db:seed`. */
export function signupAllowed(env: Env = process.env): boolean {
  return !["false", "0", "no", "off"].includes(env.ALLOW_SIGNUP?.trim().toLowerCase() ?? "");
}

/**
 * Where a paying agency manages or cancels its subscription: the payment
 * provider's hosted customer portal. A per-plan URL wins over the shared one.
 */
export function billingPortalUrl(tier: PlanTier, env: Env = process.env): string | null {
  if (tier === "free") return null;
  const perPlan = tier === "pro" ? env.BILLING_PORTAL_URL_PRO : env.BILLING_PORTAL_URL_AGENCY;
  const configured = perPlan?.trim() || env.BILLING_PORTAL_URL?.trim();
  return configured ? safeHttpUrl(configured) : null;
}

/**
 * Public origin that portal links are built from. In production only APP_URL
 * counts: the Host and X-Forwarded-Host headers are chosen by whoever sends the
 * request, so deriving a link from them would let a crafted request put an
 * attacker's domain in a link the agency then sends to its client. Outside
 * production the request's host is a convenient fallback.
 *
 * Only the origin of APP_URL is used: the app is served from the root, so a
 * path or query pasted along with it would break every link built from it.
 */
export function resolveBaseUrl(env: Env, requestHeaders: Pick<Headers, "get"> | null): string {
  const configured = env.APP_URL?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "http:" || url.protocol === "https:") return url.origin;
    } catch {
      // Not a URL: validateEnv() reports it at startup.
    }
    return configured.replace(/\/+$/, "");
  }
  if (env.NODE_ENV === "production" || !requestHeaders) {
    throw new Error("APP_URL is not set. Set it to the public https:// origin of the app; portal links are built from it.");
  }
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${protocol}://${host}`;
}

const PAID_TIERS: PaidTier[] = ["pro", "agency"];
const TIER_LABEL: Record<PaidTier, string> = { pro: "Pro", agency: "Agency" };

/**
 * Billing settings that are only partly filled in. None of them stops the app,
 * but each one either hides a plan or takes a payment that is never applied.
 * With no billing variable set there is nothing to report: billing is simply off.
 */
function billingWarnings(env: Env): string[] {
  const warnings: string[] = [];
  const value = (key: string) => env[key]?.trim() ?? "";

  const explicit = value("BILLING_PROVIDER");
  if (explicit && !isBillingProvider(explicit.toLowerCase())) {
    warnings.push(
      `BILLING_PROVIDER="${explicit}" is not one of ${BILLING_PROVIDERS.join(", ")}. It is ignored and the provider is guessed from the checkout links.`,
    );
  }

  const links = new Map<PaidTier, URL>();
  for (const tier of PAID_TIERS) {
    const key = CHECKOUT_URL_ENV[tier];
    const url = safeHttpUrl(value(key));
    if (url) links.set(tier, new URL(url));
    else if (value(key)) warnings.push(`${key} is not an http(s) URL, so the ${TIER_LABEL[tier]} plan cannot be bought.`);
    else if (PAID_TIERS.some((other) => value(CHECKOUT_URL_ENV[other]))) {
      warnings.push(`${key} is not set while the other checkout link is, so the ${TIER_LABEL[tier]} plan cannot be bought.`);
    }
  }

  if (links.size === 0) {
    const secrets = BILLING_PROVIDERS.map((provider) => WEBHOOK_SECRET_ENV[provider]).filter(value);
    if (secrets.length && PAID_TIERS.every((tier) => !value(CHECKOUT_URL_ENV[tier]))) {
      warnings.push(`${secrets.join(", ")} is set but CHECKOUT_URL_PRO and CHECKOUT_URL_AGENCY are not, so the billing page has no upgrade buttons.`);
    }
    return warnings;
  }

  const tiersByProvider = new Map<BillingProvider, PaidTier[]>();
  for (const [tier, url] of links) {
    const provider = resolveCheckoutProvider(url, env);
    tiersByProvider.set(provider, [...(tiersByProvider.get(provider) ?? []), tier]);
  }
  if (tiersByProvider.size > 1) {
    warnings.push(
      `CHECKOUT_URL_PRO and CHECKOUT_URL_AGENCY belong to different payment providers (${[...tiersByProvider.keys()].join(", ")}). Each needs its own webhook secret and product ids.`,
    );
  }

  for (const [provider, tiers] of tiersByProvider) {
    const secretKey = WEBHOOK_SECRET_ENV[provider];
    if (!value(secretKey)) {
      warnings.push(
        `The checkout links are ${provider} links but ${secretKey} is not set: the provider takes the payment, /api/webhooks/billing answers 503, and the agency stays on its old plan.`,
      );
    }

    const productKey = (tier: PaidTier) => PRODUCT_ID_ENV[provider][PAID_TIERS.indexOf(tier)];
    const missing = tiers.filter((tier) => !value(productKey(tier)));
    const noneConfigured = PRODUCT_ID_ENV[provider].every((key) => !value(key));
    if (provider === "creem" && noneConfigured) {
      warnings.push(
        `${PRODUCT_ID_ENV.creem.join(" and ")} are not set, so the plan is read from the link's metadata[plan_tier], which the buyer can edit: paying for Pro can activate Agency. Set both product ids.`,
      );
    } else {
      for (const tier of missing) {
        warnings.push(`${productKey(tier)} is not set, so a ${provider} payment for the ${TIER_LABEL[tier]} plan cannot be matched to a plan and is not applied.`);
      }
    }
  }

  const withoutPortal = [...links.keys()].filter((tier) => !billingPortalUrl(tier, env));
  if (withoutPortal.length) {
    warnings.push(
      `No usable BILLING_PORTAL_URL for ${withoutPortal.map((tier) => TIER_LABEL[tier]).join(" and ")}: paying agencies get no "Manage or cancel subscription" link, which the refund policy points them to.`,
    );
  }
  return warnings;
}

/**
 * Checks the configuration once at startup, so a missing or contradictory
 * variable stops the server with every problem listed instead of surfacing as
 * a failed request later. Returns warnings for settings that work but are
 * probably not what a production deployment wants.
 */
export function validateEnv(env: Env = process.env): { warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const attempt = <T>(check: () => T): T | undefined => {
    try {
      return check();
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  };

  const dbDriver = attempt(() => resolveDriver(env));
  const storageDriver = attempt(() => resolveStorageDriver(env));
  if (storageDriver === "s3") attempt(() => s3ConfigFromEnv(env));

  const production = env.NODE_ENV === "production";
  const appUrl = env.APP_URL?.trim();
  if (appUrl) {
    let url: URL | undefined;
    try {
      url = new URL(appUrl);
    } catch {
      // handled below
    }
    if (url?.protocol !== "http:" && url?.protocol !== "https:") {
      errors.push(`APP_URL must be a full origin such as https://portal.example.com (got "${appUrl}").`);
    } else {
      if (production && url.protocol === "http:") {
        warnings.push("APP_URL uses http://, so session cookies are not marked Secure. Use your https:// origin in production.");
      }
      if (url.pathname !== "/" || url.search || url.hash) {
        warnings.push(
          `APP_URL should be an origin with no path or query (got "${appUrl}"). Only ${url.origin} is used for portal links; set APP_URL to that.`,
        );
      }
    }
  } else if (production) {
    errors.push("APP_URL is required in production. Set it to the public https:// origin of the app; portal links are built from it.");
  }

  // Vercel sets VERCEL=1. Its filesystem does not persist, which rules out the two local defaults.
  if (env.VERCEL) {
    if (dbDriver === "better-sqlite3") warnings.push("The SQLite file database does not persist on Vercel. Point DATABASE_URL at Turso/libSQL.");
    if (storageDriver === "local") warnings.push("Local file storage does not persist on Vercel. Set STORAGE_DRIVER=s3.");
  }

  warnings.push(...billingWarnings(env));
  warnings.push(...oauthConfigWarnings(env));

  if (errors.length) throw new Error(`Invalid environment configuration:\n${errors.map((message) => `  - ${message}`).join("\n")}`);
  return { warnings };
}
