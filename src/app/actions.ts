"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import { endSession, startSession } from "@/lib/auth/session";
import { getDb } from "@/db";
import { isLocale, LOCALE_COOKIE } from "@/lib/i18n/dictionaries";
import { runAction } from "@/lib/run-action";
import { clientIp } from "@/lib/rate-limit";
import { login, signup } from "@/lib/services/accounts";
import { field } from "@/lib/validation";

export async function setLocaleAction(formData: FormData): Promise<void> {
  const locale = formData.get("locale");
  if (!isLocale(locale)) return;
  // Setting a cookie in an action re-renders the current page in the new language.
  (await cookies()).set(LOCALE_COOKIE, locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
}

export async function loginAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    // Passwords are taken as typed: trimming would change what the user chose.
    const user = await login(await getDb(), {
      email: field(formData, "email", 254),
      password: String(formData.get("password") ?? ""),
      ip: clientIp(await headers()),
    });
    await startSession(user.id);
    return { redirectTo: "/dashboard" };
  });
}

export async function signupAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { user } = await signup(await getDb(), {
      agencyName: field(formData, "agencyName", 120),
      name: field(formData, "name", 120),
      email: field(formData, "email", 254),
      password: String(formData.get("password") ?? ""),
      ip: clientIp(await headers()),
    });
    await startSession(user.id);
    return { redirectTo: "/dashboard" };
  });
}

export async function logoutAction(): Promise<void> {
  await endSession();
  redirect("/login");
}
