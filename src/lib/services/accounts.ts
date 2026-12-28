import { createHash, randomBytes } from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import type { Db } from "@/db";
import { agencies, oauthAccounts, sessions, users, type Agency, type User } from "@/db/schema";
import { OAUTH_PROVIDER_NAMES, type OAuthProfile } from "@/lib/auth/oauth";
import { hashPassword, MIN_PASSWORD_LENGTH, NO_PASSWORD, verifyPassword } from "@/lib/auth/password";
import { signupAllowed } from "@/lib/env";
import { hasCustomBranding } from "@/lib/plans";
import { consume, resetLimit, type RateLimitResult } from "@/lib/rate-limit";
import { isEmail, isHexColor, safeHttpUrl } from "@/lib/validation";
import { ServiceError } from "./errors";

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Attempts allowed per window. Login is limited per email and per address, signup per address. */
export const LOGIN_LIMIT = { perEmail: 10, perIp: 30, windowSeconds: 15 * 60 };
export const SIGNUP_LIMIT = { perIp: 5, windowSeconds: 60 * 60 };

function assertAllowed(now: Date, ...attempts: RateLimitResult[]): void {
  const blocked = attempts.filter((attempt) => !attempt.allowed);
  if (!blocked.length) return;
  const resetAt = Math.max(...blocked.map((attempt) => attempt.resetAt.getTime()));
  throw new ServiceError("tooManyAttempts", { minutes: Math.max(1, Math.ceil((resetAt - now.getTime()) / 60_000)) });
}

type AccountInput = { agencyName: string; name: string; email: string; password: string };

function validateAccountInput(input: AccountInput): string {
  const email = input.email.trim().toLowerCase();
  if (!input.agencyName.trim() || !input.name.trim()) throw new ServiceError("invalidInput");
  if (!isEmail(email)) throw new ServiceError("invalidEmail");
  if (input.password.length < MIN_PASSWORD_LENGTH) throw new ServiceError("weakPassword");
  return email;
}

export async function createAccount(db: Db, input: AccountInput): Promise<{ agency: Agency; user: User }> {
  const email = validateAccountInput(input);

  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (existing) throw new ServiceError("emailTaken");

  const [agency] = await db.insert(agencies).values({ name: input.agencyName.trim() }).returning();
  const [user] = await db
    .insert(users)
    .values({ agencyId: agency.id, email, name: input.name.trim(), passwordHash: await hashPassword(input.password) })
    .returning();
  return { agency, user };
}

export async function authenticate(db: Db, email: string, password: string): Promise<User> {
  const [user] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
  // Same error for unknown email and wrong password, so the form does not reveal which accounts exist.
  if (!user || !(await verifyPassword(password, user.passwordHash))) throw new ServiceError("invalidCredentials");
  return user;
}

/**
 * Public signup. Refused outright when ALLOW_SIGNUP=false. Otherwise throttled
 * per address, counting only submissions that got past validation, so typos in
 * the form do not use up the allowance.
 */
export async function signup(
  db: Db,
  input: AccountInput & { ip: string },
  now: Date = new Date(),
  env: Record<string, string | undefined> = process.env,
): Promise<{ agency: Agency; user: User }> {
  // Checked here as well as on the page: the form action can be called without the form.
  if (!signupAllowed(env)) throw new ServiceError("signupClosed");
  validateAccountInput(input);
  assertAllowed(now, await consume(db, `signup:ip:${input.ip}`, SIGNUP_LIMIT.perIp, SIGNUP_LIMIT.windowSeconds, now));
  return createAccount(db, input);
}

/**
 * Password login with brute-force protection. Every attempt counts against the
 * email and the address; a successful login clears the email's counter.
 */
export async function login(db: Db, input: { email: string; password: string; ip: string }, now: Date = new Date()): Promise<User> {
  const emailKey = `login:${input.email.trim().toLowerCase()}`;
  assertAllowed(
    now,
    await consume(db, `login:ip:${input.ip}`, LOGIN_LIMIT.perIp, LOGIN_LIMIT.windowSeconds, now),
    await consume(db, emailKey, LOGIN_LIMIT.perEmail, LOGIN_LIMIT.windowSeconds, now),
  );
  const user = await authenticate(db, input.email, input.password);
  await resetLimit(db, emailKey);
  return user;
}

/**
 * Signs a person in with the profile Google or Kakao returned, creating the
 * account on first use.
 *
 * 1. A provider account that has signed in before maps to its user by the
 *    provider's own id.
 * 2. Otherwise the provider must vouch for the email. An unverified address
 *    proves nothing about who owns it, so it neither opens nor creates an account.
 * 3. A verified address that already has an account is linked to it. Password
 *    signup never checked that address, so the password may have been set by
 *    someone else who registered it first: linking therefore retires the
 *    password and ends the account's sessions. From then on the provider is the way in.
 * 4. A new address gets a user and an agency workspace, under the same
 *    ALLOW_SIGNUP switch and per-address limit as the signup form.
 */
export async function loginWithOAuth(
  db: Db,
  input: { profile: OAuthProfile; ip: string; agencyName: (personName: string) => string },
  now: Date = new Date(),
  env: Record<string, string | undefined> = process.env,
): Promise<{ user: User; outcome: "returning" | "linked" | "created" }> {
  const { profile } = input;
  const [known] = await db
    .select({ user: users })
    .from(oauthAccounts)
    .innerJoin(users, eq(users.id, oauthAccounts.userId))
    .where(and(eq(oauthAccounts.provider, profile.provider), eq(oauthAccounts.providerUserId, profile.providerUserId)));
  if (known) return { user: known.user, outcome: "returning" };

  const email = profile.email?.trim().toLowerCase() ?? "";
  if (!profile.emailVerified || !isEmail(email)) throw new ServiceError("oauthEmail", { provider: OAUTH_PROVIDER_NAMES[profile.provider] });
  const identity = { provider: profile.provider, providerUserId: profile.providerUserId, email };

  const [existing] = await db.select().from(users).where(eq(users.email, email));
  if (existing) {
    await db.insert(oauthAccounts).values({ ...identity, userId: existing.id });
    if (existing.passwordHash === NO_PASSWORD) return { user: existing, outcome: "linked" };
    const [user] = await db.update(users).set({ passwordHash: NO_PASSWORD }).where(eq(users.id, existing.id)).returning();
    await db.delete(sessions).where(eq(sessions.userId, existing.id));
    return { user, outcome: "linked" };
  }

  if (!signupAllowed(env)) throw new ServiceError("signupClosed");
  assertAllowed(now, await consume(db, `signup:ip:${input.ip}`, SIGNUP_LIMIT.perIp, SIGNUP_LIMIT.windowSeconds, now));
  const name = (profile.name?.trim() || email.split("@")[0]).slice(0, 120);
  const [agency] = await db
    .insert(agencies)
    .values({ name: input.agencyName(name).trim().slice(0, 120) || name })
    .returning();
  const [user] = await db.insert(users).values({ agencyId: agency.id, email, name, passwordHash: NO_PASSWORD }).returning();
  await db.insert(oauthAccounts).values({ ...identity, userId: user.id });
  return { user, outcome: "created" };
}

/** Returns the raw token for the cookie. Only its hash is stored. */
export async function createSession(db: Db, userId: string, now: Date = new Date()): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  await db.insert(sessions).values({ tokenHash: hashToken(token), userId, expiresAt });
  return { token, expiresAt };
}

export async function getSessionUser(
  db: Db,
  token: string | undefined,
  now: Date = new Date(),
): Promise<{ user: User; agency: Agency } | null> {
  if (!token) return null;
  const [row] = await db
    .select({ user: users, agency: agencies, expiresAt: sessions.expiresAt })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(agencies, eq(agencies.id, users.agencyId))
    .where(eq(sessions.tokenHash, hashToken(token)));
  if (!row || row.expiresAt.getTime() <= now.getTime()) return null;
  return { user: row.user, agency: row.agency };
}

export async function deleteSession(db: Db, token: string | undefined): Promise<void> {
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

export async function updateAgencyProfile(
  db: Db,
  agency: Agency,
  input: { name: string; logoUrl?: string; brandColor?: string },
): Promise<Agency> {
  const name = input.name.trim();
  if (!name) throw new ServiceError("invalidInput");
  const logoInput = input.logoUrl?.trim() ?? "";
  const colorInput = input.brandColor?.trim() ?? "";

  if (!hasCustomBranding(agency.planTier)) {
    // Branding is an Agency-plan feature. The settings form disables these fields on lower plans,
    // so receiving them means the request was crafted by hand.
    if (logoInput || colorInput) throw new ServiceError("brandingLocked");
    const [updated] = await db.update(agencies).set({ name }).where(eq(agencies.id, agency.id)).returning();
    return updated;
  }

  const logoUrl = logoInput ? safeHttpUrl(logoInput) : null;
  if (logoInput && !logoUrl) throw new ServiceError("invalidUrl");
  if (colorInput && !isHexColor(colorInput)) throw new ServiceError("invalidColor");

  const [updated] = await db
    .update(agencies)
    .set({ name, logoUrl, brandColor: colorInput || null })
    .where(eq(agencies.id, agency.id))
    .returning();
  return updated;
}
