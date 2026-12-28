import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { SiteFooter } from "@/components/SiteFooter";
import { LocaleScope, Wordmark } from "@/components/ui";
import { OAUTH_PROVIDER_NAMES } from "@/lib/auth/oauth";
import { getCurrentUser } from "@/lib/auth/session";
import type { Locale, Translator } from "@/lib/i18n/dictionaries";
import { getI18n } from "@/lib/i18n/server";
import { paidTierFromParam, PLANS, postAuthPath, type PaidTier } from "@/lib/plans";

export type AuthQuery = Promise<Record<string, string | string[] | undefined>>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/**
 * The reason a social login sent the visitor back here (`?error=`). The query
 * string is the visitor's to edit, so only known codes become text, the
 * provider must be one of ours, and nothing from the URL is shown as written.
 */
function loginNotice(t: Translator, query: Record<string, string | string[] | undefined>): string | null {
  const code = first(query.error);
  if (code === "signupClosed") return t("errors.signupClosed");
  if (code === "tooManyAttempts") {
    const minutes = Number.parseInt(first(query.minutes) ?? "", 10);
    return t("errors.tooManyAttempts", { minutes: Number.isFinite(minutes) ? Math.min(Math.max(minutes, 1), 120) : 1 });
  }
  const provider = Object.values(OAUTH_PROVIDER_NAMES).find((name) => name === first(query.provider));
  if (!provider) return null;
  if (code === "oauthCancelled" || code === "oauthState" || code === "oauthEmail" || code === "oauthFailed") return t(`errors.${code}`, { provider });
  return null;
}

/**
 * Shared frame for the login and signup pages. Signed-in visitors go straight
 * on: to the dashboard, or to checkout when the link named a paid plan
 * (`?plan=pro`), which the forms and the social buttons carry through.
 */
export async function AuthShell({
  title,
  searchParams,
  children,
}: {
  title: (t: Translator) => string;
  searchParams: AuthQuery;
  children: (t: Translator, context: { locale: Locale; plan: PaidTier | null; planQuery: string }) => ReactNode;
}) {
  const query = await searchParams;
  const plan = paidTierFromParam(first(query.plan));
  if (await getCurrentUser()) redirect(postAuthPath(plan));
  const { locale, t } = await getI18n();
  const notice = loginNotice(t, query);
  return (
    <LocaleScope locale={locale} className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <Link href="/" aria-label="ClientPort">
          <Wordmark className="text-lg" />
        </Link>
        <LanguageSwitcher />
      </header>
      <main className="mx-auto w-full max-w-sm flex-1 px-6 py-10">
        <h1 className="text-2xl font-semibold tracking-tight">{title(t)}</h1>
        <div className="panel mt-6 p-6">
          {notice ? (
            <p role="alert" className="form-error mb-4" data-testid="auth-notice">
              {notice}
            </p>
          ) : null}
          {plan ? (
            <p className="mb-4 rounded-md bg-accent-soft px-3 py-2 text-sm text-accent-strong" data-testid="selected-plan">
              {t("auth.planNote", { plan: t(`pricing.${plan}.name`), price: `$${PLANS[plan].priceMonthly}` })}
            </p>
          ) : null}
          {children(t, { locale, plan, planQuery: plan ? `?plan=${plan}` : "" })}
        </div>
      </main>
      <SiteFooter locale={locale} t={t} />
    </LocaleScope>
  );
}
