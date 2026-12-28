import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { SiteFooter } from "@/components/SiteFooter";
import { LocaleScope, Wordmark } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/session";
import type { Locale, Translator } from "@/lib/i18n/dictionaries";
import { getI18n } from "@/lib/i18n/server";

/** Shared frame for the login and signup pages. Signed-in visitors go straight to the dashboard. */
export async function AuthShell({
  title,
  children,
}: {
  title: (t: Translator) => string;
  children: (t: Translator, locale: Locale) => ReactNode;
}) {
  if (await getCurrentUser()) redirect("/dashboard");
  const { locale, t } = await getI18n();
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
        <div className="panel mt-6 p-6">{children(t, locale)}</div>
      </main>
      <SiteFooter locale={locale} t={t} />
    </LocaleScope>
  );
}
