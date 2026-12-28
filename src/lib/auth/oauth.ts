import { randomBytes, timingSafeEqual } from "node:crypto";
import { OAUTH_PROVIDERS, type OAuthProvider } from "@/db/schema";
import { paidTierFromParam, type PaidTier } from "@/lib/plans";

type Env = Record<string, string | undefined>;
type Json = Record<string, unknown>;

export const OAUTH_PROVIDER_NAMES: Record<OAuthProvider, string> = {
  google: "Google",
  microsoft: "Microsoft",
  github: "GitHub",
  kakao: "Kakao",
};

/** For Kakao the client id is the app's REST API key. */
const CREDENTIALS_ENV: Record<OAuthProvider, { id: string; secret: string }> = {
  google: { id: "GOOGLE_CLIENT_ID", secret: "GOOGLE_CLIENT_SECRET" },
  microsoft: { id: "MICROSOFT_CLIENT_ID", secret: "MICROSOFT_CLIENT_SECRET" },
  github: { id: "GITHUB_CLIENT_ID", secret: "GITHUB_CLIENT_SECRET" },
  kakao: { id: "KAKAO_CLIENT_ID", secret: "KAKAO_CLIENT_SECRET" },
};

const MICROSOFT_LOGIN = "https://login.microsoftonline.com";
/** The tenant every personal Microsoft account (outlook.com, hotmail.com, ...) lives in. */
const MICROSOFT_CONSUMER_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";
/** `common`, `organizations`, `consumers`, a tenant id or a tenant domain. It becomes part of a URL path. */
const MICROSOFT_TENANT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/;
const UUID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Which accounts may sign in with Microsoft: MICROSOFT_TENANT_ID, or `common` (work, school and personal) when unset. */
function microsoftTenant(env: Env): string | null {
  const tenant = env.MICROSOFT_TENANT_ID?.trim() || "common";
  return MICROSOFT_TENANT_PATTERN.test(tenant) ? tenant : null;
}

export type OAuthConfig = {
  provider: OAuthProvider;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** Microsoft only. */
  tenant?: string;
};

function endpoints(config: OAuthConfig): { authorize: string; token: string } {
  switch (config.provider) {
    case "google":
      return { authorize: "https://accounts.google.com/o/oauth2/v2/auth", token: "https://oauth2.googleapis.com/token" };
    case "microsoft":
      return {
        authorize: `${MICROSOFT_LOGIN}/${config.tenant}/oauth2/v2.0/authorize`,
        token: `${MICROSOFT_LOGIN}/${config.tenant}/oauth2/v2.0/token`,
      };
    case "github":
      return { authorize: "https://github.com/login/oauth/authorize", token: "https://github.com/login/oauth/access_token" };
    case "kakao":
      return { authorize: "https://kauth.kakao.com/oauth/authorize", token: "https://kauth.kakao.com/oauth/token" };
  }
}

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
  const config: OAuthConfig = { provider, clientId, clientSecret, redirectUri: `${origin}${oauthCallbackPath(provider)}` };
  if (provider !== "microsoft") return config;
  const tenant = microsoftTenant(env);
  return tenant ? { ...config, tenant } : null;
}

export function enabledOAuthProviders(env: Env = process.env): OAuthProvider[] {
  return OAUTH_PROVIDERS.filter((provider) => oauthConfig(provider, env) !== null);
}

/** The enabled providers in the order their buttons are shown: Kakao leads for Korean readers and closes the list for everyone else. */
export function oauthProvidersFor(locale: string, env: Env = process.env): OAuthProvider[] {
  const enabled = enabledOAuthProviders(env);
  return locale === "ko" ? [...enabled.filter((provider) => provider === "kakao"), ...enabled.filter((provider) => provider !== "kakao")] : enabled;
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
    else if (hasId && provider === "microsoft" && !microsoftTenant(env)) {
      warnings.push(
        "MICROSOFT_TENANT_ID must be common, organizations, consumers, a tenant id or a tenant domain, so the Microsoft login button is hidden.",
      );
    }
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
  const url = new URL(endpoints(config).authorize);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  if (config.provider === "google" || config.provider === "microsoft") {
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("prompt", "select_account");
  }
  if (config.provider === "microsoft") url.searchParams.set("response_mode", "query");
  // user:email lets us read which of the person's addresses GitHub has verified.
  if (config.provider === "github") url.searchParams.set("scope", "read:user user:email");
  // Kakao gets no `scope`: it then asks for the consent items set in the app's console,
  // which must include the account email.
  return url.toString();
}

export type OAuthProfile = {
  provider: OAuthProvider;
  /** The provider's own stable id for the person: Google and Microsoft `sub`, GitHub and Kakao `id`. */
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
const asId = (value: unknown): string => (typeof value === "number" || typeof value === "string" ? String(value).trim() : "");
const isTrue = (value: unknown): boolean => value === true || value === "true" || value === 1 || value === "1";

async function readJson(response: Response, what: string): Promise<unknown> {
  const body = await response.text();
  // The body may quote the code or a token, so only the status and the provider's error code are reported.
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(body);
  } catch {
    // not JSON
  }
  if (!response.ok) {
    throw new OAuthProviderError(`${what} failed with HTTP ${response.status} (${asText(asRecord(parsed).error) ?? "no error code"})`);
  }
  return parsed;
}

/**
 * Turns what a provider says about the person into one shape. `payload` is the
 * userinfo answer for Google and Kakao, the ID token's claims for Microsoft
 * (already checked by `microsoftIdTokenClaims`), and `{ user, emails }` for GitHub.
 */
export function parseOAuthProfile(provider: OAuthProvider, payload: unknown): OAuthProfile {
  const data = asRecord(payload);
  switch (provider) {
    case "google": {
      const providerUserId = asText(data.sub);
      if (!providerUserId) throw new OAuthProviderError("google profile has no sub");
      return {
        provider,
        providerUserId,
        email: asText(data.email)?.toLowerCase() ?? null,
        emailVerified: isTrue(data.email_verified),
        name: asText(data.name),
      };
    }
    case "microsoft": {
      const providerUserId = asText(data.sub);
      if (!providerUserId) throw new OAuthProviderError("microsoft id token has no sub");
      return {
        provider,
        providerUserId,
        email: asText(data.email)?.toLowerCase() ?? null,
        // The `email` claim of a work or school account is whatever its directory says, and a
        // directory's admin can write any address there. Microsoft marks the ones whose domain the
        // directory has proven it owns with `xms_edov`; personal accounts are verified by Microsoft itself.
        emailVerified: isTrue(data.xms_edov) || asText(data.tid)?.toLowerCase() === MICROSOFT_CONSUMER_TENANT,
        name: asText(data.name),
      };
    }
    case "github": {
      const user = asRecord(data.user);
      const providerUserId = asId(user.id);
      if (!providerUserId) throw new OAuthProviderError("github profile has no id");
      // The profile's public email is free text. Only the primary address from /user/emails says whether it was verified.
      const primary = (Array.isArray(data.emails) ? data.emails : []).map(asRecord).find((entry) => entry.primary === true);
      return {
        provider,
        providerUserId,
        email: asText(primary?.email)?.toLowerCase() ?? null,
        emailVerified: primary?.verified === true,
        name: asText(user.name) ?? asText(user.login),
      };
    }
    case "kakao": {
      const account = asRecord(data.kakao_account);
      const providerUserId = asId(data.id);
      if (!providerUserId) throw new OAuthProviderError("kakao profile has no id");
      return {
        provider,
        providerUserId,
        email: asText(account.email)?.toLowerCase() ?? null,
        emailVerified: account.is_email_valid === true && account.is_email_verified === true,
        name: asText(asRecord(account.profile).nickname) ?? asText(asRecord(data.properties).nickname),
      };
    }
  }
}

/**
 * Reads the claims of a Microsoft ID token and checks that it was issued for
 * this app, by the tenant it names, and has not expired. The signature is not
 * checked: the token is taken only from Microsoft's token endpoint, over TLS,
 * in exchange for our client secret, and never from the browser.
 */
export function microsoftIdTokenClaims(config: OAuthConfig, idToken: string, now: Date = new Date()): Json {
  let claims: Json = {};
  try {
    claims = asRecord(JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")));
  } catch {
    // handled by the checks below
  }
  const tenant = asText(claims.tid)?.toLowerCase();
  if (claims.aud !== config.clientId) throw new OAuthProviderError("microsoft id token was issued for another app");
  if (!tenant || !UUID_PATTERN.test(tenant) || claims.iss !== `${MICROSOFT_LOGIN}/${tenant}/v2.0`) {
    throw new OAuthProviderError("microsoft id token has an unexpected issuer");
  }
  if (config.tenant && UUID_PATTERN.test(config.tenant) && tenant !== config.tenant.toLowerCase()) {
    throw new OAuthProviderError("microsoft id token comes from another tenant");
  }
  // Five minutes of slack for clocks that disagree.
  if (typeof claims.exp !== "number" || claims.exp * 1000 < now.getTime() - 5 * 60_000) throw new OAuthProviderError("microsoft id token has expired");
  return claims;
}

/** Trades the one-time code for a token and reads who logged in. Every call goes straight to the provider over TLS. */
export async function fetchOAuthProfile(
  config: OAuthConfig,
  code: string,
  fetchImpl: typeof fetch = fetch,
  now: Date = new Date(),
): Promise<OAuthProfile> {
  const { provider } = config;
  const form = new URLSearchParams({ code, client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: config.redirectUri });
  // GitHub's token endpoint takes no grant_type; the others require it.
  if (provider !== "github") form.set("grant_type", "authorization_code");
  const tokenResponse = await fetchImpl(endpoints(config).token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: form,
    signal: AbortSignal.timeout(10_000),
  });
  const tokens = asRecord(await readJson(tokenResponse, `${provider} token request`));
  // GitHub reports a refused code with HTTP 200 and an `error` field.
  const refused = asText(tokens.error);
  if (refused) throw new OAuthProviderError(`${provider} token request was refused (${refused})`);

  if (provider === "microsoft") {
    const idToken = asText(tokens.id_token);
    if (!idToken) throw new OAuthProviderError("microsoft token response has no id_token");
    return parseOAuthProfile(provider, microsoftIdTokenClaims(config, idToken, now));
  }

  const accessToken = asText(tokens.access_token);
  if (!accessToken) throw new OAuthProviderError(`${provider} token response has no access_token`);
  const get = async (url: string, what: string, accept = "application/json") =>
    readJson(
      await fetchImpl(url, {
        // GitHub's API refuses requests that carry no User-Agent.
        headers: { authorization: `Bearer ${accessToken}`, accept, "user-agent": "ClientPort" },
        signal: AbortSignal.timeout(10_000),
      }),
      `${provider} ${what} request`,
    );

  if (provider === "github") {
    const accept = "application/vnd.github+json";
    const [user, emails] = await Promise.all([
      get("https://api.github.com/user", "profile", accept),
      get("https://api.github.com/user/emails", "emails", accept),
    ]);
    return parseOAuthProfile(provider, { user, emails });
  }
  const profileUrl = provider === "google" ? "https://openidconnect.googleapis.com/v1/userinfo" : "https://kapi.kakao.com/v2/user/me";
  return parseOAuthProfile(provider, await get(profileUrl, "profile"));
}
