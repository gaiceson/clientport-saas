import Link from "next/link";
import type { Locale, Translator } from "@/lib/i18n/dictionaries";
import { businessDetails, LEGAL_PAGES } from "@/lib/legal/business";

/** Links to the three legal pages. On its own for screens that already have a footer. */
export function LegalLinks({ t, className = "" }: { t: Translator; className?: string }) {
  return (
    <nav aria-label={t("legal.nav")} className={`flex flex-wrap gap-x-5 gap-y-1 ${className}`}>
      {LEGAL_PAGES.map((slug) => (
        <Link key={slug} href={`/${slug}`} className="underline-offset-2 hover:text-ink hover:underline">
          {t(`legal.${slug}`)}
        </Link>
      ))}
    </nav>
  );
}

/** Public footer: legal links and the details of the business that operates the site. */
export function SiteFooter({ locale, t }: { locale: Locale; t: Translator }) {
  const business = businessDetails(locale);
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto max-w-6xl space-y-3 px-6 py-6 text-[13px] text-muted">
        <LegalLinks t={t} />
        <p data-testid="business-info">
          {business.name} · {t("legal.business.representative")}: {business.representative} · {t("legal.business.registration")}:{" "}
          {business.registrationNumber}
          <br />
          {business.address} ·{" "}
          <a href={`mailto:${business.email}`} className="underline-offset-2 hover:text-ink hover:underline">
            {business.email}
          </a>
        </p>
        <p>© 2026 {business.name}</p>
      </div>
    </footer>
  );
}
