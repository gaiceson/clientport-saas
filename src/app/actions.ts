"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import { endSession, startSession } from "@/lib/auth/session";
import { getDb } from "@/db";
import { isLocale, LOCALE_COOKIE } from "@/lib/i18n/dictionaries";
import { runAction } from "@/lib/run-action";
import { authenticate, createAccount } from "@/lib/services/accounts";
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
    const user = await authenticate(await getDb(), field(formData, "email", 254), String(formData.get("password") ?? ""));
    await startSession(user.id);
    return { redirectTo: "/dashboard" };
  });
}

export async function signupAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { user } = await createAccount(await getDb(), {
      agencyName: field(formData, "agencyName", 120),
      name: field(formData, "name", 120),
      email: field(formData, "email", 254),
      password: String(formData.get("password") ?? ""),
    });
    await startSession(user.id);
    return { redirectTo: "/dashboard" };
  });
}

export async function logoutAction(): Promise<void> {
  await endSession();
  redirect("/login");
}
