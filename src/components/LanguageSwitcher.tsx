"use client";

import { useI18n } from "@/components/I18nProvider";
import { isLocale, LOCALE_NAMES, LOCALES } from "@/lib/i18n/config";

/**
 * Language menu for the page header. The visible part is a compact button (the
 * language code on phones, its full name from `sm` up); a transparent native
 * `<select>` lies over it, so the menu, keyboard handling and the phone's own
 * picker come from the browser.
 */
export function LanguageSwitcher({ className = "" }: { className?: string }) {
  const { locale, t, setLocale } = useI18n();
  return (
    <span className={`lang-switch ${className}`}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true" className="shrink-0 text-muted">
        <circle cx="8" cy="8" r="6.25" />
        <path d="M1.75 8h12.5M8 1.75c1.8 1.7 2.7 3.8 2.7 6.25S9.8 12.55 8 14.25C6.2 12.55 5.3 10.45 5.3 8S6.2 3.45 8 1.75z" />
      </svg>
      <span aria-hidden="true" className="uppercase sm:hidden">
        {locale}
      </span>
      <span aria-hidden="true" className="hidden sm:inline" lang={locale}>
        {LOCALE_NAMES[locale]}
      </span>
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" className="shrink-0 text-muted">
        <path d="M2 3.75L5 6.75l3-3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <select
        aria-label={t("common.language")}
        data-testid="language-select"
        value={locale}
        onChange={(event) => {
          if (isLocale(event.target.value)) setLocale(event.target.value);
        }}
      >
        {LOCALES.map((option) => (
          <option key={option} value={option} lang={option}>
            {LOCALE_NAMES[option]}
          </option>
        ))}
      </select>
    </span>
  );
}
