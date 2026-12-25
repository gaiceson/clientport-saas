import { resolveDriver } from "@/db";
import type { PlanTier } from "@/db/schema";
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
 */
export function resolveBaseUrl(env: Env, requestHeaders: Pick<Headers, "get"> | null): string {
  const configured = env.APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (env.NODE_ENV === "production" || !requestHeaders) {
    throw new Error("APP_URL is not set. Set it to the public https:// origin of the app; portal links are built from it.");
  }
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${protocol}://${host}`;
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
    let protocol: string | undefined;
    try {
      protocol = new URL(appUrl).protocol;
    } catch {
      // handled below
    }
    if (protocol !== "http:" && protocol !== "https:") {
      errors.push(`APP_URL must be a full origin such as https://portal.example.com (got "${appUrl}").`);
    } else if (production && protocol === "http:") {
      warnings.push("APP_URL uses http://, so session cookies are not marked Secure. Use your https:// origin in production.");
    }
  } else if (production) {
    errors.push("APP_URL is required in production. Set it to the public https:// origin of the app; portal links are built from it.");
  }

  // Vercel sets VERCEL=1. Its filesystem does not persist, which rules out the two local defaults.
  if (env.VERCEL) {
    if (dbDriver === "better-sqlite3") warnings.push("The SQLite file database does not persist on Vercel. Point DATABASE_URL at Turso/libSQL.");
    if (storageDriver === "local") warnings.push("Local file storage does not persist on Vercel. Set STORAGE_DRIVER=s3.");
  }

  if (errors.length) throw new Error(`Invalid environment configuration:\n${errors.map((message) => `  - ${message}`).join("\n")}`);
  return { warnings };
}
