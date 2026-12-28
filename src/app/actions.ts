"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import { endSession, startSession } from "@/lib/auth/session";
import { getDb } from "@/db";
import { paidTierFromParam, postAuthPath } from "@/lib/plans";
import { runAction } from "@/lib/run-action";
import { clientIp } from "@/lib/rate-limit";
import { login, signup } from "@/lib/services/accounts";
import { field } from "@/lib/validation";

export async function loginAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  return runAction(async () => {
    // Passwords are taken as typed: trimming would change what the user chose.
    const user = await login(await getDb(), {
      email: field(formData, "email", 254),
      password: String(formData.get("password") ?? ""),
      ip: clientIp(await headers()),
    });
    await startSession(user.id);
    return { redirectTo: postAuthPath(paidTierFromParam(formData.get("plan"))) };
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
    return { redirectTo: postAuthPath(paidTierFromParam(formData.get("plan"))) };
  });
}

export async function logoutAction(): Promise<void> {
  await endSession();
  redirect("/login");
}
