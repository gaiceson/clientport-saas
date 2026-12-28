import { randomBytes, timingSafeEqual } from "node:crypto";
import { OAUTH_PROVIDERS, type OAuthProvider } from "@/db/schema";
import { paidTierFromParam, type PaidTier } from "@/lib/plans";

type Env = Record<string, string | undefined>;
type Json = Record<string, unknown>;

export const OAUTH_PROVIDER_NAMES: Record<OAuthProvider, string> = { google: "Google", kakao: "Kakao" };

/** For Kakao the client id is the app's REST API key. */
const CREDENTIALS_ENV: Record<OAuthProvider, { id: string; secret: string }> = {
  google: { id: "GOOGLE_CLIENT_ID", secret: "GOOGLE_CLIENT_SECRET" },
  kakao: { id: "KAKAO_CLIENT_ID", secret: "KAKAO_CLIENT_SECRET" },
};

const ENDPOINTS: Record<OAuthProvider, { authorize: string; token: string; profile: string }> = {
  google: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    profile: "https://openidconnect.googleapis.com/v1/userinfo",
  },
  kakao: {
    authorize: "https://kauth.kakao.com/oauth/authorize",
    token: "https://kauth.kakao.com/oauth/token",
    profile: "https://kapi.kakao.com/v2/user/me",
  },
};

export type OAuthConfig = { provider: OAuthProvider; clientId: string; clientSecret: string; redirectUri: string };

export function isOAuthProvider(value: unknown): value is OAuthProvider {
  return typeof value === "string" && (OAUTH_PROVIDERS as readonly string[]).includes(value);
}

/** The address each provider sends the visitor back to. It has to be registered with the provider, character for character. */
export function oauthCallbackPath(provider: OAuthProvider): string {
  return `/api/auth/oauth/${provider}/callback`;
}

/**
 * A provider is switched on by its client id, its client secret and APP_URL
 * together. The callback address is built from APP_URL alone, never from the
 * request's Host header, so a forged header cannot send a login elsewhere.
 * Returns null when any of the three is missing: the button is then not shown
 * and the routes answer 404.
 */
export function oauthConfig(provider: OAuthProvider, env: Env = process.env): OAuthConfig | null {
  const clientId = env[CREDENTIALS_ENV[provider].id]?.trim();
  const clientSecret = env[CREDENTIALS_ENV[provider].secret]?.trim();
  if (!clientId || !clientSecret) return null;
  let origin: string;
  try {
    const url = new URL(env.APP_URL?.trim() ?? "");
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    origin = url.origin;
  } catch {
    return null;
  }
  return { provider, clientId, clientSecret, redirectUri: `${origin}${oauthCallbackPath(provider)}` };
}

export function enabledOAuthProviders(env: Env = process.env): OAuthProvider[] {
  return OAUTH_PROVIDERS.filter((provider) => oauthConfig(provider, env) !== null);
}

/** Half-set credentials, for the startup check: the button stays hidden and nothing else says why. */
export function oauthConfigWarnings(env: Env = process.env): string[] {
  const warnings: string[] = [];
  for (const provider of OAUTH_PROVIDERS) {
    const { id, secret } = CREDENTIALS_ENV[provider];
    const name = OAUTH_PROVIDER_NAMES[provider];
    const hasId = Boolean(env[id]?.trim());
    const hasSecret = Boolean(env[secret]?.trim());
    if (hasId !== hasSecret) warnings.push(`${hasId ? id : secret} is set but ${hasId ? secret : id} is not, so the ${name} login button is hidden.`);
    else if (hasId && !env.APP_URL?.trim()) warnings.push(`${id} is set but APP_URL is not, so the ${name} login button is hidden.`);
  }
  return warnings;
}

// --- state -----------------------------------------------------------------

/** Holds the `state` value while the visitor is at the provider. HttpOnly, and sent only to the OAuth routes. */
export const OAUTH_STATE_COOKIE = "cp_oauth_state";
export const OAUTH_STATE_PATH = "/api/auth/oauth";
export const OAUTH_STATE_MAX_AGE_SECONDS = 10 * 60;

/**
 * A random `state` for one login attempt. The cookie keeps it next to the
 * provider it was issued for and the plan the visitor came for, so both come
 * back from the browser that started the login and from nowhere else.
 */
export function createOAuthState(provider: OAuthProvider, plan: PaidTier | null): { state: string; cookieValue: string } {
  const state = randomBytes(32).toString("base64url");
  return { state, cookieValue: [provider, state, plan ?? ""].join(".") };
}

/**
 * The callback is honoured only when its `state` equals the one in the cookie.
 * Without that check, anyone could make a visitor's browser finish a login the
 * attacker started, signing the visitor in to the attacker's account.
 */
export function verifyOAuthState(
  cookieValue: string | undefined,
  provider: OAuthProvider,
  returnedState: string | null,
): { ok: true; plan: PaidTier | null } | { ok: false } {
  const [cookieProvider, state, plan, ...rest] = (cookieValue ?? "").split(".");
  if (rest.length || cookieProvider !== provider || !state || !returnedState) return { ok: false };
  const expected = Buffer.from(state);
  const actual = Buffer.from(returnedState);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return { ok: false };
  return { ok: true, plan: paidTierFromParam(plan) };
}

// --- provider calls --------------------------------------------------------

export function authorizationUrl(config: OAuthConfig, state: string): string {
  const url = new URL(ENDPOINTS[config.provider].authorize);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  if (config.provider === "google") {
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("prompt", "select_account");
  }
  // Kakao gets no `scope`: it then asks for the consent items set in the app's console,
  // which must include the account email.
  return url.toString();
}

export type OAuthProfile = {
  provider: OAuthProvider;
  /** The provider's own stable id for the person: Google `sub`, Kakao `id`. */
  providerUserId: string;
  email: string | null;
  /** Whether the provider vouches that the person controls `email`. */
  emailVerified: boolean;
  name: string | null;
};

/** The provider refused the code, or answered with something other than a profile. */
export class OAuthProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OAuthProviderError";
  }
}

const asRecord = (value: unknown): Json => (value && typeof value === "object" ? (value as Json) : {});
const asText = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

async function readJson(response: Response, what: string): Promise<Json> {
  const body = await response.text();
  // The body may quote the code or a token, so only the status and the provider's error code are reported.
  let parsed: Json = {};
  try {
    parsed = asRecord(JSON.parse(body));
  } catch {
    // not JSON
  }
  if (!response.ok) throw new OAuthProviderError(`${what} failed with HTTP ${response.status} (${asText(parsed.error) ?? "no error code"})`);
  return parsed;
}

export function parseOAuthProfile(provider: OAuthProvider, payload: unknown): OAuthProfile {
  const data = asRecord(payload);
  if (provider === "google") {
    const providerUserId = asText(data.sub);
    if (!providerUserId) throw new OAuthProviderError("google profile has no sub");
    return {
      provider,
      providerUserId,
      email: asText(data.email)?.toLowerCase() ?? null,
      emailVerified: data.email_verified === true || data.email_verified === "true",
      name: asText(data.name),
    };
  }
  const account = asRecord(data.kakao_account);
  const providerUserId = typeof data.id === "number" || typeof data.id === "string" ? String(data.id) : "";
  if (!providerUserId) throw new OAuthProviderError("kakao profile has no id");
  return {
    provider,
    providerUserId,
    email: asText(account.email)?.toLowerCase() ?? null,
    emailVerified: account.is_email_valid === true && account.is_email_verified === true,
    name: asText(asRecord(account.profile).nickname) ?? asText(asRecord(data.properties).nickname),
  };
}

/** Trades the one-time code for an access token and reads who logged in. Both calls go straight to the provider over TLS. */
export async function fetchOAuthProfile(config: OAuthConfig, code: string, fetchImpl: typeof fetch = fetch): Promise<OAuthProfile> {
  const endpoints = ENDPOINTS[config.provider];
  const tokenResponse = await fetchImpl(endpoints.token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const accessToken = asText((await readJson(tokenResponse, `${config.provider} token request`)).access_token);
  if (!accessToken) throw new OAuthProviderError(`${config.provider} token response has no access_token`);

  const profileResponse = await fetchImpl(endpoints.profile, {
    headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  return parseOAuthProfile(config.provider, await readJson(profileResponse, `${config.provider} profile request`));
}
