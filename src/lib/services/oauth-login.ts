import type { Db } from "@/db";
import type { User } from "@/db/schema";
import { fetchOAuthProfile, OAUTH_PROVIDER_NAMES, OAuthProviderError, verifyOAuthState, type OAuthConfig } from "@/lib/auth/oauth";
import type { PaidTier } from "@/lib/plans";
import { loginWithOAuth } from "./accounts";
import { ServiceError, type ServiceErrorCode } from "./errors";

export type OAuthCallbackResult =
  | { ok: true; user: User; plan: PaidTier | null; outcome: "returning" | "linked" | "created" }
  | { ok: false; code: ServiceErrorCode; detail: Record<string, string | number>; plan: PaidTier | null };

/**
 * Everything the callback route decides, kept apart from cookies and redirects
 * so it can be tested without a browser or a provider.
 *
 * The `state` check comes first and nothing else runs without it: not the
 * provider's own error report, and above all not the code exchange.
 */
export async function completeOAuthCallback(
  db: Db,
  input: {
    config: OAuthConfig;
    /** Query string the provider sent the visitor back with. */
    query: URLSearchParams;
    stateCookie: string | undefined;
    ip: string;
    agencyName: (personName: string) => string;
    fetchImpl?: typeof fetch;
    now?: Date;
    env?: Record<string, string | undefined>;
  },
): Promise<OAuthCallbackResult> {
  const { config, query } = input;
  const provider = OAUTH_PROVIDER_NAMES[config.provider];
  const state = verifyOAuthState(input.stateCookie, config.provider, query.get("state"));
  if (!state.ok) return { ok: false, code: "oauthState", detail: { provider }, plan: null };
  const fail = (code: ServiceErrorCode, detail: Record<string, string | number> = {}): OAuthCallbackResult => ({
    ok: false,
    code,
    detail: { provider, ...detail },
    plan: state.plan,
  });

  // The visitor pressed Cancel at the provider, or the provider refused the request.
  if (query.get("error")) return fail(query.get("error") === "access_denied" ? "oauthCancelled" : "oauthFailed");
  const code = query.get("code");
  if (!code) return fail("oauthFailed");

  try {
    const profile = await fetchOAuthProfile(config, code, input.fetchImpl);
    const { user, outcome } = await loginWithOAuth(db, { profile, ip: input.ip, agencyName: input.agencyName }, input.now, input.env);
    return { ok: true, user, plan: state.plan, outcome };
  } catch (error) {
    if (error instanceof ServiceError) return fail(error.code, error.detail);
    // Provider errors carry a status and an error code only; anything else is unexpected and worth the stack.
    console.error("[oauth]", error instanceof OAuthProviderError ? error.message : error);
    return fail("oauthFailed");
  }
}
