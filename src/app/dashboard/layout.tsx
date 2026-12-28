import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { logoutAction } from "@/app/actions";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { LocaleScope, PageLoading, Wordmark } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { getI18n } from "@/lib/i18n/server";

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
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
          <Link href="/dashboard" aria-label="ClientPort">
            <Wordmark />
          </Link>
          <nav aria-label="Main" className="flex flex-wrap items-center gap-1 text-sm">
            <Link href="/dashboard" className="btn-quiet">
              {t("nav.projects")}
            </Link>
            <Link href="/dashboard/settings" className="btn-quiet">
              {t("nav.settings")}
            </Link>
            <Link href="/dashboard/billing" className="btn-quiet">
              {t("nav.billing")}
            </Link>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden text-sm text-muted sm:inline" title={user.email}>
              {agency.name}
            </span>
            <LanguageSwitcher />
            <form action={logoutAction}>
              <button type="submit" className="btn-secondary">
                {t("nav.logout")}
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">{children}</main>
    </LocaleScope>
  );
}
