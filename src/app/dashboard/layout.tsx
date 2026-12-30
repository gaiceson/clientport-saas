import type { Metadata } from "next";
import Link from "next/link";
import { Fragment, Suspense, type ReactNode } from "react";
import { logoutAction } from "@/app/actions";
import { ContactButton } from "@/components/ContactButton";
import { HelpButton } from "@/components/HelpButton";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { NavLink } from "@/components/NavLink";
import { LocaleScope, PageLoading, Wordmark } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import type { Translator } from "@/lib/i18n/dictionaries";
import { getI18n } from "@/lib/i18n/server";
import { LEGAL_PAGES } from "@/lib/legal/business";

export const metadata: Metadata = { title: "Dashboard", robots: { index: false } };

export default function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <DashboardShell>{children}</DashboardShell>
    </Suspense>
  );
}

async function DashboardShell({ children }: { children: ReactNode }) {
  const { user, agency } = await requireUser();
  const { locale, t } = await getI18n();

  return (
    <LocaleScope locale={locale} className="flex flex-1 flex-col">
      <header className="border-b border-line bg-surface">
        <div className="relative mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6 xl:max-w-none">
          <Link href="/dashboard" aria-label="ClientPort">
            <Wordmark />
          </Link>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-3">
            <span className="hidden text-sm text-muted sm:inline" title={user.email}>
              {agency.name}
            </span>
            <HelpButton />
            <LanguageSwitcher />
            <form action={logoutAction}>
              <button type="submit" className="btn-secondary">
                {t("nav.logout")}
              </button>
            </form>
          </div>
        </div>
      </header>
      <div className="flex flex-1 flex-col xl:flex-row">
        {/* A left sidebar on wide screens; a menu row under the header on smaller ones. */}
        <aside className="border-b border-line bg-surface px-2 py-1.5 sm:px-4 xl:w-60 xl:shrink-0 xl:border-r xl:border-b-0 xl:px-3 xl:py-6" data-testid="sidebar">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-1 gap-y-1 xl:sticky xl:mx-0 xl:max-w-none xl:top-6 xl:flex-col xl:flex-nowrap xl:items-stretch xl:gap-0">
            <nav aria-label="Main" className="flex flex-wrap gap-1 xl:flex-col">
              <NavLink href="/dashboard" screens={["projects", "newProject", "project"]}>
                {t("nav.projects")}
              </NavLink>
              <NavLink href="/dashboard/settings" screens={["settings"]}>
                {t("nav.settings")}
              </NavLink>
              <NavLink href="/dashboard/billing" screens={["billing"]}>
                {t("nav.billing")}
              </NavLink>
            </nav>
            <hr className="mx-1 hidden h-5 border-t-0 border-l border-line sm:block xl:mx-0 xl:my-4 xl:h-0 xl:border-t xl:border-l-0" />
            <nav aria-label={t("nav.support")} className="flex flex-wrap gap-1 xl:flex-col" data-testid="support-nav">
              <p className="hidden px-2.5 pb-1 text-xs font-medium text-muted xl:block" aria-hidden="true">
                {t("nav.support")}
              </p>
              <NavLink href="/dashboard/guide" screens={["guide"]}>
                {t("nav.guide")}
              </NavLink>
              <ContactButton className="nav-link" />
            </nav>
            <LegalLine t={t} className="mt-5 hidden px-2.5 xl:block" />
          </div>
        </aside>
        <main className="min-w-0 flex-1">
          <div className="mx-auto w-full max-w-6xl px-6 py-8">{children}</div>
        </main>
        <LegalLine t={t} className="border-t border-line px-6 py-4 text-center xl:hidden" />
      </div>
    </LocaleScope>
  );
}

/** The three legal pages as one small line: in the sidebar on wide screens, under the page otherwise. */
function LegalLine({ t, className }: { t: Translator; className: string }) {
  return (
    <p className={`text-xs leading-relaxed text-muted ${className}`} data-testid="support-legal">
      {LEGAL_PAGES.map((slug, index) => (
        <Fragment key={slug}>
          {index > 0 && <span aria-hidden="true"> · </span>}
          <Link href={`/${slug}`} className="whitespace-nowrap underline-offset-2 hover:text-ink hover:underline">
            {t(`legal.${slug}`)}
          </Link>
        </Fragment>
      ))}
    </p>
  );
}
