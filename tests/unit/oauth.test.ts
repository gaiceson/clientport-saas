import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { agencies, oauthAccounts, sessions, users } from "@/db/schema";
import {
  authorizationUrl,
  createOAuthState,
  enabledOAuthProviders,
  fetchOAuthProfile,
  microsoftIdTokenClaims,
  oauthConfig,
  oauthConfigWarnings,
  oauthProvidersFor,
  parseOAuthProfile,
  verifyOAuthState,
  type OAuthProfile,
} from "@/lib/auth/oauth";
import { NO_PASSWORD } from "@/lib/auth/password";
import { checkoutProviderLabel } from "@/lib/billing/checkout";
import { validateEnv } from "@/lib/env";
import { paidTierFromParam, postAuthPath } from "@/lib/plans";
import { authenticate, createSession, getSessionUser, loginWithOAuth, SIGNUP_LIMIT } from "@/lib/services/accounts";
import { ServiceError } from "@/lib/services/errors";
import { completeOAuthCallback } from "@/lib/services/oauth-login";
import { setup } from "./helpers";

const rejectsWith = async (promise: Promise<unknown>, code: string) => {
  await expect(promise).rejects.toBeInstanceOf(ServiceError);
  await expect(promise).rejects.toMatchObject({ code });
};

const ENV = {
  APP_URL: "https://portal.example.com",
  GOOGLE_CLIENT_ID: "google-id",
  GOOGLE_CLIENT_SECRET: "google-secret",
  KAKAO_CLIENT_ID: "kakao-rest-key",
  KAKAO_CLIENT_SECRET: "kakao-secret",
};
const google = oauthConfig("google", ENV)!;
const kakao = oauthConfig("kakao", ENV)!;
const agencyName = (name: string) => `${name}'s workspace`;
const profile = (overrides: Partial<OAuthProfile> = {}): OAuthProfile => ({
  provider: "google",
  providerUserId: "g-1001",
  email: "mina@example.com",
  emailVerified: true,
  name: "Mina Park",
  ...overrides,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Stands in for the provider: answers the token call, then every profile call, and records them all. */
function fakeProvider(profileBody: unknown | ((url: string) => unknown), token: Response = json({ access_token: "at-123" })) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    if (calls.length === 1) return token;
    return json(typeof profileBody === "function" ? profileBody(String(input)) : profileBody);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

afterEach(() => vi.restoreAllMocks());

describe("social login configuration", () => {
  it("switches a provider on only with its id, its secret and APP_URL", () => {
    expect(enabledOAuthProviders(ENV)).toEqual(["google", "kakao"]);
    expect(enabledOAuthProviders({})).toEqual([]);
    expect(enabledOAuthProviders({ ...ENV, KAKAO_CLIENT_SECRET: " " })).toEqual(["google"]);
    expect(enabledOAuthProviders({ ...ENV, GOOGLE_CLIENT_ID: undefined })).toEqual(["kakao"]);
    expect(enabledOAuthProviders({ ...ENV, APP_URL: undefined })).toEqual([]);
    expect(enabledOAuthProviders({ ...ENV, APP_URL: "portal.example.com" })).toEqual([]);
  });

  it("builds the callback address from APP_URL's origin alone", () => {
    expect(google.redirectUri).toBe("https://portal.example.com/api/auth/oauth/google/callback");
    expect(oauthConfig("kakao", { ...ENV, APP_URL: "https://portal.example.com/app/?x=1" })?.redirectUri).toBe(
      "https://portal.example.com/api/auth/oauth/kakao/callback",
    );
  });

  it("warns at startup about a half-configured provider", () => {
    expect(oauthConfigWarnings(ENV)).toEqual([]);
    expect(oauthConfigWarnings({})).toEqual([]);
    expect(oauthConfigWarnings({ ...ENV, GOOGLE_CLIENT_SECRET: "" })).toEqual([
      "GOOGLE_CLIENT_ID is set but GOOGLE_CLIENT_SECRET is not, so the Google login button is hidden.",
    ]);
    expect(oauthConfigWarnings({ KAKAO_CLIENT_SECRET: "s" })[0]).toMatch(/KAKAO_CLIENT_SECRET is set but KAKAO_CLIENT_ID is not/);
    expect(oauthConfigWarnings({ ...ENV, APP_URL: "" })).toHaveLength(2);
    expect(validateEnv({ GOOGLE_CLIENT_ID: "id" }).warnings.join("\n")).toMatch(/Google login button is hidden/);
  });

  it("sends the visitor to each provider with our client id, callback and state", () => {
    const toGoogle = new URL(authorizationUrl(google, "state-1"));
    expect(toGoogle.origin + toGoogle.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(toGoogle.searchParams)).toMatchObject({
      client_id: "google-id",
      redirect_uri: google.redirectUri,
      response_type: "code",
      state: "state-1",
      scope: "openid email profile",
    });
    const toKakao = new URL(authorizationUrl(kakao, "state-2"));
    expect(toKakao.origin + toKakao.pathname).toBe("https://kauth.kakao.com/oauth/authorize");
    expect(Object.fromEntries(toKakao.searchParams)).toMatchObject({ client_id: "kakao-rest-key", redirect_uri: kakao.redirectUri, state: "state-2" });
    // The secret never travels through the browser.
    expect(toGoogle.toString() + toKakao.toString()).not.toMatch(/secret/);
  });
});

describe("OAuth state (CSRF)", () => {
  it("accepts only the state that the same browser was given for the same provider", () => {
    const { state, cookieValue } = createOAuthState("google", "pro");
    expect(state.length).toBeGreaterThanOrEqual(43);
    expect(createOAuthState("google", null).state).not.toBe(state);
    expect(verifyOAuthState(cookieValue, "google", state)).toEqual({ ok: true, plan: "pro" });
    expect(verifyOAuthState(createOAuthState("kakao", null).cookieValue, "kakao", "x")).toEqual({ ok: false });
    expect(verifyOAuthState(cookieValue, "kakao", state)).toEqual({ ok: false });
    expect(verifyOAuthState(cookieValue, "google", `${state}x`)).toEqual({ ok: false });
    expect(verifyOAuthState(cookieValue, "google", null)).toEqual({ ok: false });
    expect(verifyOAuthState(undefined, "google", state)).toEqual({ ok: false });
    expect(verifyOAuthState("google..", "google", "")).toEqual({ ok: false });
  });

  it("carries only a known paid plan", () => {
    const { state } = createOAuthState("kakao", null);
    expect(verifyOAuthState(`kakao.${state}.`, "kakao", state)).toEqual({ ok: true, plan: null });
    expect(verifyOAuthState(`kakao.${state}.enterprise`, "kakao", state)).toEqual({ ok: true, plan: null });
    expect(verifyOAuthState(`kakao.${state}.agency`, "kakao", state)).toEqual({ ok: true, plan: "agency" });
  });
});

describe("provider profile", () => {
  it("reads a Google profile", () => {
    expect(parseOAuthProfile("google", { sub: "1001", email: "Mina@Example.com", email_verified: true, name: "Mina Park" })).toEqual({
      provider: "google",
      providerUserId: "1001",
      email: "mina@example.com",
      emailVerified: true,
      name: "Mina Park",
    });
    expect(parseOAuthProfile("google", { sub: "1001", email: "a@example.com", email_verified: false }).emailVerified).toBe(false);
    expect(() => parseOAuthProfile("google", { email: "a@example.com" })).toThrow(/no sub/);
  });

  it("reads a Kakao profile and trusts the email only when Kakao says it is valid and verified", () => {
    const account = { email: "Jun@Example.com", is_email_valid: true, is_email_verified: true, profile: { nickname: "준" } };
    expect(parseOAuthProfile("kakao", { id: 2002, kakao_account: account })).toEqual({
      provider: "kakao",
      providerUserId: "2002",
      email: "jun@example.com",
      emailVerified: true,
      name: "준",
    });
    expect(parseOAuthProfile("kakao", { id: 2002, kakao_account: { ...account, is_email_verified: false } }).emailVerified).toBe(false);
    // The visitor declined the email consent item: there is an id and nothing else.
    expect(parseOAuthProfile("kakao", { id: 2002 })).toMatchObject({ email: null, emailVerified: false, name: null });
    expect(() => parseOAuthProfile("kakao", {})).toThrow(/no id/);
  });

  it("trades the code for a token, then asks for the profile with it", async () => {
    const { calls, fetchImpl } = fakeProvider({ sub: "1001", email: "mina@example.com", email_verified: true, name: "Mina" });
    await expect(fetchOAuthProfile(google, "code-1", fetchImpl)).resolves.toMatchObject({ providerUserId: "1001", emailVerified: true });
    expect(calls[0].url).toBe("https://oauth2.googleapis.com/token");
    expect(calls[0].init?.method).toBe("POST");
    expect(Object.fromEntries(calls[0].init?.body as URLSearchParams)).toEqual({
      grant_type: "authorization_code",
      code: "code-1",
      client_id: "google-id",
      client_secret: "google-secret",
      redirect_uri: google.redirectUri,
    });
    expect(calls[1].url).toBe("https://openidconnect.googleapis.com/v1/userinfo");
    expect(new Headers(calls[1].init?.headers).get("authorization")).toBe("Bearer at-123");

    const viaKakao = fakeProvider({ id: 2002 });
    await fetchOAuthProfile(kakao, "code-2", viaKakao.fetchImpl);
    expect(viaKakao.calls.map((call) => call.url)).toEqual(["https://kauth.kakao.com/oauth/token", "https://kapi.kakao.com/v2/user/me"]);
  });

  it("reports a refused code by status and error code, without echoing the response", async () => {
    const refused = fakeProvider({}, json({ error: "invalid_grant", error_description: "code code-1 was already used" }, 400));
    const attempt = fetchOAuthProfile(google, "code-1", refused.fetchImpl);
    await expect(attempt).rejects.toThrow("google token request failed with HTTP 400 (invalid_grant)");
    await expect(attempt).rejects.not.toThrow(/code-1/);
    expect(refused.calls).toHaveLength(1);
    await expect(fetchOAuthProfile(google, "c", fakeProvider({}, json({})).fetchImpl)).rejects.toThrow(/no access_token/);
  });
});

describe("signing in with a provider", () => {
  it("creates the user and a default agency workspace on first login", async () => {
    const { db } = await setup();
    const { user, outcome } = await loginWithOAuth(db, { profile: profile(), ip: "203.0.113.1", agencyName });
    expect(outcome).toBe("created");
    expect(user).toMatchObject({ email: "mina@example.com", name: "Mina Park", passwordHash: NO_PASSWORD });
    const [agency] = await db.select().from(agencies).where(eq(agencies.id, user.agencyId));
    expect(agency).toMatchObject({ name: "Mina Park's workspace", planTier: "free" });
    expect(await db.select().from(oauthAccounts)).toMatchObject([{ userId: user.id, provider: "google", providerUserId: "g-1001" }]);
    // No password can open an account that never had one.
    await rejectsWith(authenticate(db, "mina@example.com", NO_PASSWORD), "invalidCredentials");
    await rejectsWith(authenticate(db, "mina@example.com", ""), "invalidCredentials");
  });

  it("names the account after the email when the provider shares no name", async () => {
    const { db } = await setup();
    const { user } = await loginWithOAuth(db, { profile: profile({ name: null }), ip: "203.0.113.1", agencyName });
    expect(user.name).toBe("mina");
  });

  it("recognises a returning identity by the provider's id, even after the email changed there", async () => {
    const { db } = await setup();
    const first = await loginWithOAuth(db, { profile: profile(), ip: "203.0.113.1", agencyName });
    const again = await loginWithOAuth(db, { profile: profile({ email: "new@example.com", emailVerified: false }), ip: "203.0.113.1", agencyName });
    expect(again).toMatchObject({ outcome: "returning", user: { id: first.user.id, email: "mina@example.com" } });
    expect(await db.select().from(oauthAccounts)).toHaveLength(1);
  });

  it("keeps Google and Kakao identities apart, and lets both open the same account", async () => {
    const { db } = await setup();
    const viaGoogle = await loginWithOAuth(db, { profile: profile({ providerUserId: "777" }), ip: "203.0.113.1", agencyName });
    const viaKakao = await loginWithOAuth(db, { profile: profile({ provider: "kakao", providerUserId: "777" }), ip: "203.0.113.1", agencyName });
    expect(viaKakao).toMatchObject({ outcome: "linked", user: { id: viaGoogle.user.id } });
    expect(await db.select().from(oauthAccounts)).toHaveLength(2);
    expect(await db.select().from(users).where(eq(users.email, "mina@example.com"))).toHaveLength(1);
  });

  it("links an existing email account, retiring its unverified password and its sessions", async () => {
    const { db, user, agency } = await setup("pro");
    const { token } = await createSession(db, user.id);
    const linked = await loginWithOAuth(db, { profile: profile({ email: user.email.toUpperCase() }), ip: "203.0.113.1", agencyName });
    expect(linked).toMatchObject({ outcome: "linked", user: { id: user.id, agencyId: agency.id, passwordHash: NO_PASSWORD } });
    // Whoever set that password, and whoever was signed in with it, is out.
    await rejectsWith(authenticate(db, user.email, "correct horse battery"), "invalidCredentials");
    expect(await getSessionUser(db, token)).toBeNull();
    expect(await db.select().from(sessions)).toHaveLength(0);
    expect(await db.select().from(agencies)).toHaveLength(1);
  });

  it("refuses an email the provider does not vouch for, so an account cannot be claimed by typing its address", async () => {
    const { db, user } = await setup();
    for (const unverified of [profile({ email: user.email, emailVerified: false }), profile({ email: null }), profile({ email: "not-an-email" })]) {
      await rejectsWith(loginWithOAuth(db, { profile: unverified, ip: "203.0.113.1", agencyName }), "oauthEmail");
    }
    expect(await db.select().from(oauthAccounts)).toHaveLength(0);
    await expect(authenticate(db, user.email, "correct horse battery")).resolves.toMatchObject({ id: user.id });
  });

  it("creates no account while signup is closed, but still lets existing ones in", async () => {
    const { db, user } = await setup();
    const closed = { ALLOW_SIGNUP: "false" };
    await rejectsWith(loginWithOAuth(db, { profile: profile(), ip: "203.0.113.1", agencyName }, new Date(), closed), "signupClosed");
    expect(await db.select().from(users)).toHaveLength(1);
    const existing = await loginWithOAuth(db, { profile: profile({ email: user.email }), ip: "203.0.113.1", agencyName }, new Date(), closed);
    expect(existing.outcome).toBe("linked");
  });

  it("counts new social accounts against the signup limit of the address", async () => {
    const { db } = await setup();
    const now = new Date("2026-06-01T09:00:00Z");
    const signUp = (n: number) =>
      loginWithOAuth(db, { profile: profile({ providerUserId: `g-${n}`, email: `person${n}@example.com` }), ip: "203.0.113.9", agencyName }, now);
    for (let n = 0; n < SIGNUP_LIMIT.perIp; n += 1) await signUp(n);
    await rejectsWith(signUp(99), "tooManyAttempts");
    // Returning users are not new accounts and are not held back.
    await expect(signUp(0)).resolves.toMatchObject({ outcome: "returning" });
  });
});

describe("OAuth callback", () => {
  const googleProfile = { sub: "g-1001", email: "mina@example.com", email_verified: true, name: "Mina Park" };
  const callback = async (query: Record<string, string>, stateCookie: string | undefined, fetchImpl = fakeProvider(googleProfile).fetchImpl) => {
    const { db } = await setup();
    const result = await completeOAuthCallback(db, { config: google, query: new URLSearchParams(query), stateCookie, ip: "203.0.113.1", agencyName, fetchImpl });
    return { db, result };
  };

  it("signs the visitor in and hands back the plan they came for", async () => {
    const { state, cookieValue } = createOAuthState("google", "pro");
    const { result } = await callback({ code: "code-1", state }, cookieValue);
    expect(result).toMatchObject({ ok: true, plan: "pro", outcome: "created", user: { email: "mina@example.com" } });
  });

  it("stops before talking to the provider when the state does not match", async () => {
    const provider = fakeProvider(googleProfile);
    const { cookieValue } = createOAuthState("google", "pro");
    for (const [query, cookie] of [
      [{ code: "code-1", state: "forged" }, cookieValue],
      [{ code: "code-1" }, cookieValue],
      [{ code: "code-1", state: "anything" }, undefined],
      [{ error: "access_denied", state: "forged" }, cookieValue],
    ] as const) {
      const { db, result } = await callback(query, cookie, provider.fetchImpl);
      expect(result).toEqual({ ok: false, code: "oauthState", detail: { provider: "Google" }, plan: null });
      expect(await db.select().from(oauthAccounts)).toHaveLength(0);
    }
    expect(provider.calls).toHaveLength(0);
  });

  it("tells a cancelled login from a failed one and keeps the plan for the retry", async () => {
    const { state, cookieValue } = createOAuthState("google", "agency");
    expect((await callback({ error: "access_denied", state }, cookieValue)).result).toMatchObject({ ok: false, code: "oauthCancelled", plan: "agency" });
    expect((await callback({ error: "server_error", state }, cookieValue)).result).toMatchObject({ ok: false, code: "oauthFailed" });
    expect((await callback({ state }, cookieValue)).result).toMatchObject({ ok: false, code: "oauthFailed" });
  });

  it("turns a provider failure into a plain error and logs no response body", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { state, cookieValue } = createOAuthState("google", null);
    const refused = fakeProvider({}, json({ error: "invalid_grant", error_description: "secret detail" }, 400));
    const { result } = await callback({ code: "code-1", state }, cookieValue, refused.fetchImpl);
    expect(result).toEqual({ ok: false, code: "oauthFailed", detail: { provider: "Google" }, plan: null });
    expect(log).toHaveBeenCalledWith("[oauth]", "google token request failed with HTTP 400 (invalid_grant)");
  });

  it("passes on why an account could not be opened", async () => {
    const { state, cookieValue } = createOAuthState("google", null);
    const unverified = fakeProvider({ ...googleProfile, email_verified: false });
    const { result } = await callback({ code: "code-1", state }, cookieValue, unverified.fetchImpl);
    expect(result).toMatchObject({ ok: false, code: "oauthEmail", detail: { provider: "Google" } });
  });
});

describe("plan carried through signup", () => {
  it("accepts only the paid plans from a link", () => {
    expect(paidTierFromParam("pro")).toBe("pro");
    expect(paidTierFromParam("agency")).toBe("agency");
    for (const value of ["free", "PRO", "", null, undefined, ["pro"], "//evil.example"]) expect(paidTierFromParam(value)).toBeNull();
  });

  it("lands on checkout for a paid plan and on the dashboard otherwise", () => {
    expect(postAuthPath("pro")).toBe("/dashboard/billing?plan=pro");
    expect(postAuthPath("agency")).toBe("/dashboard/billing?plan=agency");
    expect(postAuthPath(null)).toBe("/dashboard");
  });

  it("names the payment provider that the checkout links belong to", () => {
    expect(checkoutProviderLabel({})).toBe("Creem");
    expect(checkoutProviderLabel({ CHECKOUT_URL_PRO: "https://www.creem.io/payment/prod_1" })).toBe("Creem");
    expect(checkoutProviderLabel({ CHECKOUT_URL_AGENCY: "https://buy.stripe.com/abc" })).toBe("Stripe");
    expect(checkoutProviderLabel({ BILLING_PROVIDER: "polar" })).toBe("Polar");
  });
});

const ALL = {
  ...ENV,
  MICROSOFT_CLIENT_ID: "11112222-bbbb-3333-cccc-4444dddd5555",
  MICROSOFT_CLIENT_SECRET: "microsoft-secret",
  GITHUB_CLIENT_ID: "github-id",
  GITHUB_CLIENT_SECRET: "github-secret",
};
const microsoft = oauthConfig("microsoft", ALL)!;
const github = oauthConfig("github", ALL)!;
const WORK_TENANT = "aaaabbbb-0000-cccc-1111-dddd2222eeee";
const CONSUMER_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";
const now = new Date("2026-06-01T09:00:00Z");

const msClaims = (overrides: Record<string, unknown> = {}) => ({
  aud: microsoft.clientId,
  iss: `https://login.microsoftonline.com/${WORK_TENANT}/v2.0`,
  tid: WORK_TENANT,
  exp: Math.floor(now.getTime() / 1000) + 3600,
  sub: "ms-sub-1",
  name: "Morgan Lee",
  email: "Morgan@Contoso.com",
  ...overrides,
});
/** An unsigned token in the shape of a JWT: header, claims, signature. */
const idToken = (claims: Record<string, unknown>) =>
  ["{}", JSON.stringify(claims), "signature"].map((part) => Buffer.from(part).toString("base64url")).join(".");

describe("four providers", () => {
  it("shows each provider only when it is configured, in a fixed order", () => {
    expect(enabledOAuthProviders(ALL)).toEqual(["google", "microsoft", "github", "kakao"]);
    expect(enabledOAuthProviders({ ...ALL, GITHUB_CLIENT_SECRET: "" })).toEqual(["google", "microsoft", "kakao"]);
    expect(enabledOAuthProviders({ APP_URL: ALL.APP_URL, MICROSOFT_CLIENT_ID: "id", MICROSOFT_CLIENT_SECRET: "s" })).toEqual(["microsoft"]);
    expect(oauthConfigWarnings(ALL)).toEqual([]);
    expect(oauthConfigWarnings({ GITHUB_CLIENT_ID: "id" })[0]).toMatch(/GITHUB_CLIENT_ID is set but GITHUB_CLIENT_SECRET is not, so the GitHub login button is hidden/);
  });

  it("puts Kakao first for Korean readers and last for everyone else", () => {
    expect(oauthProvidersFor("ko", ALL)).toEqual(["kakao", "google", "microsoft", "github"]);
    for (const locale of ["en", "ja", "es"]) expect(oauthProvidersFor(locale, ALL)).toEqual(["google", "microsoft", "github", "kakao"]);
    expect(oauthProvidersFor("ko", { ...ALL, KAKAO_CLIENT_ID: "" })).toEqual(["google", "microsoft", "github"]);
    expect(oauthProvidersFor("ko", {})).toEqual([]);
  });

  it("signs Microsoft users in through the common tenant unless MICROSOFT_TENANT_ID names another", () => {
    expect(microsoft.tenant).toBe("common");
    const url = new URL(authorizationUrl(microsoft, "state-3"));
    expect(url.origin + url.pathname).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: microsoft.clientId,
      redirect_uri: "https://portal.example.com/api/auth/oauth/microsoft/callback",
      response_type: "code",
      scope: "openid email profile",
      state: "state-3",
    });
    const single = oauthConfig("microsoft", { ...ALL, MICROSOFT_TENANT_ID: ` ${WORK_TENANT} ` })!;
    expect(authorizationUrl(single, "s")).toContain(`https://login.microsoftonline.com/${WORK_TENANT}/oauth2/v2.0/authorize?`);
    expect(oauthConfig("microsoft", { ...ALL, MICROSOFT_TENANT_ID: "contoso.onmicrosoft.com" })?.tenant).toBe("contoso.onmicrosoft.com");

    // The tenant becomes part of a URL, so anything that is not a plain name switches the provider off.
    for (const MICROSOFT_TENANT_ID of ["common/../evil", "a b", "https://evil.example", "?x=1"]) {
      expect(oauthConfig("microsoft", { ...ALL, MICROSOFT_TENANT_ID })).toBeNull();
      expect(oauthConfigWarnings({ ...ALL, MICROSOFT_TENANT_ID }).join()).toMatch(/MICROSOFT_TENANT_ID must be/);
    }
  });

  it("asks GitHub for the scopes that reveal the verified email", () => {
    const url = new URL(authorizationUrl(github, "state-4"));
    expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: "github-id",
      redirect_uri: "https://portal.example.com/api/auth/oauth/github/callback",
      scope: "read:user user:email",
      state: "state-4",
    });
  });
});

describe("Microsoft ID token", () => {
  it("accepts a token issued to this app by the tenant it names", () => {
    expect(microsoftIdTokenClaims(microsoft, idToken(msClaims()), now)).toMatchObject({ sub: "ms-sub-1", tid: WORK_TENANT });
  });

  it("refuses a token for another app, from an unexpected issuer, from another tenant, or past its expiry", () => {
    const refuses = (claims: Record<string, unknown>, config = microsoft) => () => microsoftIdTokenClaims(config, idToken(claims), now);
    expect(refuses(msClaims({ aud: "someone-elses-app" }))).toThrow(/another app/);
    expect(refuses(msClaims({ iss: "https://login.evil.example/x/v2.0" }))).toThrow(/unexpected issuer/);
    expect(refuses(msClaims({ iss: `https://login.microsoftonline.com/${CONSUMER_TENANT}/v2.0` }))).toThrow(/unexpected issuer/);
    expect(refuses(msClaims({ tid: undefined }))).toThrow(/unexpected issuer/);
    expect(refuses(msClaims({ exp: Math.floor(now.getTime() / 1000) - 3600 }))).toThrow(/expired/);
    expect(refuses(msClaims({ exp: undefined }))).toThrow(/expired/);
    const pinned = oauthConfig("microsoft", { ...ALL, MICROSOFT_TENANT_ID: CONSUMER_TENANT })!;
    expect(refuses(msClaims(), pinned)).toThrow(/another tenant/);
    expect(() => microsoftIdTokenClaims(microsoft, "not-a-token", now)).toThrow(/another app/);
  });

  it("trusts the email only when Microsoft marks its domain as verified, or for a personal account", () => {
    expect(parseOAuthProfile("microsoft", msClaims({ xms_edov: true }))).toEqual({
      provider: "microsoft",
      providerUserId: "ms-sub-1",
      email: "morgan@contoso.com",
      emailVerified: true,
      name: "Morgan Lee",
    });
    // A directory admin can put any address in the email claim of their own users.
    expect(parseOAuthProfile("microsoft", msClaims({ email: "victim@gmail.com" })).emailVerified).toBe(false);
    expect(parseOAuthProfile("microsoft", msClaims({ xms_edov: false })).emailVerified).toBe(false);
    expect(parseOAuthProfile("microsoft", msClaims({ tid: CONSUMER_TENANT, email: "morgan@outlook.com" })).emailVerified).toBe(true);
    expect(parseOAuthProfile("microsoft", msClaims({ email: undefined, xms_edov: true }))).toMatchObject({ email: null });
    expect(() => parseOAuthProfile("microsoft", msClaims({ sub: undefined }))).toThrow(/no sub/);
  });

  it("is read from the token endpoint's answer, with no second request", async () => {
    const provider = fakeProvider({}, json({ access_token: "at", id_token: idToken(msClaims({ xms_edov: true })) }));
    await expect(fetchOAuthProfile(microsoft, "code-3", provider.fetchImpl, now)).resolves.toMatchObject({
      provider: "microsoft",
      email: "morgan@contoso.com",
      emailVerified: true,
    });
    expect(provider.calls).toHaveLength(1);
    expect(provider.calls[0].url).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/token");
    expect(Object.fromEntries(provider.calls[0].init?.body as URLSearchParams)).toEqual({
      grant_type: "authorization_code",
      code: "code-3",
      client_id: microsoft.clientId,
      client_secret: "microsoft-secret",
      redirect_uri: microsoft.redirectUri,
    });
    await expect(fetchOAuthProfile(microsoft, "c", fakeProvider({}).fetchImpl, now)).rejects.toThrow(/no id_token/);
  });

  it("does not open or link an account on an email Microsoft has not verified", async () => {
    const { db, user } = await setup();
    const unverified = parseOAuthProfile("microsoft", msClaims({ email: user.email }));
    const attempt = loginWithOAuth(db, { profile: unverified, ip: "203.0.113.1", agencyName });
    await rejectsWith(attempt, "oauthEmail");
    await expect(attempt).rejects.toMatchObject({ detail: { provider: "Microsoft" } });
    expect(await db.select().from(oauthAccounts)).toHaveLength(0);
  });
});

describe("GitHub profile", () => {
  const user = { id: 583231, login: "octocat", name: "The Octocat", email: "public@example.com" };
  const emails = [
    { email: "old@example.com", primary: false, verified: true, visibility: null },
    { email: "Octo@Example.com", primary: true, verified: true, visibility: "private" },
  ];

  it("takes the primary address from the email list, and only if GitHub verified it", () => {
    expect(parseOAuthProfile("github", { user, emails })).toEqual({
      provider: "github",
      providerUserId: "583231",
      email: "octo@example.com",
      emailVerified: true,
      name: "The Octocat",
    });
    const unverified = [{ ...emails[1], verified: false }];
    expect(parseOAuthProfile("github", { user, emails: unverified })).toMatchObject({ email: "octo@example.com", emailVerified: false });
    // The address shown on the profile page is free text and proves nothing.
    expect(parseOAuthProfile("github", { user, emails: [] })).toMatchObject({ email: null, emailVerified: false });
    expect(parseOAuthProfile("github", { user, emails: { message: "Not Found" } })).toMatchObject({ email: null, emailVerified: false });
    expect(parseOAuthProfile("github", { user: { ...user, name: null }, emails }).name).toBe("octocat");
    expect(() => parseOAuthProfile("github", { user: {}, emails })).toThrow(/no id/);
  });

  it("exchanges the code, then reads the profile and the email list with the token", async () => {
    const provider = fakeProvider((url: string) => (url.endsWith("/user/emails") ? emails : user), json({ access_token: "gho_test", token_type: "bearer" }));
    await expect(fetchOAuthProfile(github, "code-4", provider.fetchImpl)).resolves.toMatchObject({
      providerUserId: "583231",
      email: "octo@example.com",
      emailVerified: true,
    });
    expect(provider.calls[0].url).toBe("https://github.com/login/oauth/access_token");
    expect(new Headers(provider.calls[0].init?.headers).get("accept")).toBe("application/json");
    expect(Object.fromEntries(provider.calls[0].init?.body as URLSearchParams)).toEqual({
      code: "code-4",
      client_id: "github-id",
      client_secret: "github-secret",
      redirect_uri: github.redirectUri,
    });
    expect(provider.calls.slice(1).map((call) => call.url).sort()).toEqual(["https://api.github.com/user", "https://api.github.com/user/emails"]);
    for (const call of provider.calls.slice(1)) {
      const headers = new Headers(call.init?.headers);
      expect(headers.get("authorization")).toBe("Bearer gho_test");
      expect(headers.get("user-agent")).toBeTruthy();
    }
  });

  it("recognises a refused code, which GitHub reports with HTTP 200", async () => {
    const refused = fakeProvider({}, json({ error: "bad_verification_code", error_description: "The code passed is incorrect or expired." }));
    await expect(fetchOAuthProfile(github, "code-4", refused.fetchImpl)).rejects.toThrow("github token request was refused (bad_verification_code)");
    expect(refused.calls).toHaveLength(1);
  });

  it("signs a GitHub user in and links a later Microsoft login with the same verified address", async () => {
    const { db } = await setup();
    const viaGithub = await loginWithOAuth(db, { profile: parseOAuthProfile("github", { user, emails }), ip: "203.0.113.1", agencyName });
    expect(viaGithub).toMatchObject({ outcome: "created", user: { email: "octo@example.com", name: "The Octocat" } });
    const viaMicrosoft = await loginWithOAuth(db, {
      profile: parseOAuthProfile("microsoft", msClaims({ email: "octo@example.com", xms_edov: true })),
      ip: "203.0.113.1",
      agencyName,
    });
    expect(viaMicrosoft).toMatchObject({ outcome: "linked", user: { id: viaGithub.user.id } });
    expect((await db.select().from(oauthAccounts)).map((row) => row.provider).sort()).toEqual(["github", "microsoft"]);
  });
});
