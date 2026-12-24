import { refresh } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import type { Locale, Translator } from "@/lib/i18n/dictionaries";
import { getI18n } from "@/lib/i18n/server";
import { ServiceError } from "@/lib/services/errors";

type Outcome = { ok?: string; redirectTo?: string } | void;

/**
 * Shared wrapper for form actions: runs the mutation, turns a ServiceError
 * into a translated message for the form, and refreshes the page on success.
 */
export async function runAction(work: (t: Translator, locale: Locale) => Promise<Outcome>): Promise<ActionState> {
  const { t, locale } = await getI18n();
  let outcome: Outcome;
  try {
    outcome = await work(t, locale);
  } catch (error) {
    // Lets Next.js control-flow errors through, e.g. the redirect to /login when the session has ended.
    unstable_rethrow(error);
    if (error instanceof ServiceError) return { error: t(`errors.${error.code}`, error.detail) };
    console.error("[action]", error);
    return { error: t("errors.generic") };
  }
  // redirect() works by throwing, so it has to happen outside the try block.
  if (outcome?.redirectTo) redirect(outcome.redirectTo);
  refresh();
  return { ok: outcome?.ok };
}
