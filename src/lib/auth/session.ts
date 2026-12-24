import { cache } from "react";
import { io } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import type { Agency, User } from "@/db/schema";
import { createSession, deleteSession, getSessionUser } from "@/lib/services/accounts";

export const SESSION_COOKIE = "cp_session";

/** Secure cookies in production, unless APP_URL says the app is deliberately served over plain http. */
function secureCookies(): boolean {
  return process.env.NODE_ENV === "production" && !process.env.APP_URL?.startsWith("http://");
}

/** Deduplicated per request, so layouts, pages and actions can all call it freely. */
export const getCurrentUser = cache(async (): Promise<{ user: User; agency: Agency } | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  // A session is only valid "as of now" and is checked against live data, so a prefetch must
  // never capture the result. io() defers everything below to the real request.
  await io();
  return getSessionUser(await getDb(), token);
});

export async function requireUser(): Promise<{ user: User; agency: Agency }> {
  const session = await getCurrentUser();
  if (!session) redirect("/login");
  return session;
}

export async function startSession(userId: string): Promise<void> {
  const { token, expiresAt } = await createSession(await getDb(), userId);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies(),
    path: "/",
    expires: expiresAt,
  });
}

export async function endSession(): Promise<void> {
  const store = await cookies();
  await deleteSession(await getDb(), store.get(SESSION_COOKIE)?.value);
  store.delete(SESSION_COOKIE);
}

/** Public origin used to build portal links. APP_URL wins; otherwise the request's own host. */
export async function getBaseUrl(): Promise<string> {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${protocol}://${host}`;
}
