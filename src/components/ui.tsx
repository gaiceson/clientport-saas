import type { ReactNode } from "react";
import { setLocaleAction } from "@/app/actions";
import { LOCALES, type Locale } from "@/lib/i18n/dictionaries";

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight text-ink ${className}`}>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
        <rect x="1" y="1" width="18" height="18" rx="4" fill="var(--color-accent)" />
        <path d="M5.5 10.4l3 3 6-6.6" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      ClientPort
    </span>
  );
}

const LOCALE_LABELS: Record<Locale, { short: string; full: string }> = {
  en: { short: "EN", full: "English" },
  ko: { short: "KO", full: "한국어" },
};

/** EN/KO switch. A plain form, so it works without client-side JavaScript. */
export function LocaleToggle({ locale, label }: { locale: Locale; label: string }) {
  return (
    <form action={setLocaleAction} role="group" aria-label={label} className="inline-flex overflow-hidden rounded-md border border-line-strong">
      {LOCALES.map((option) => (
        <button
          key={option}
          type="submit"
          name="locale"
          value={option}
          lang={option}
          aria-pressed={option === locale}
          title={LOCALE_LABELS[option].full}
          className={`cursor-pointer px-2.5 py-1 text-xs font-medium ${
            option === locale ? "bg-ink text-white" : "bg-surface text-muted hover:text-ink"
          }`}
        >
          {LOCALE_LABELS[option].short}
        </button>
      ))}
    </form>
  );
}

/**
 * Progress drawn as one segment per step, so the bar shows which steps are
 * done rather than only how many.
 */
export function ProgressTrack({ steps, label }: { steps: boolean[]; label: string }) {
  const done = steps.filter(Boolean).length;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={steps.length}
      aria-valuenow={done}
      aria-valuetext={label}
      className="flex h-2 w-full gap-[3px]"
    >
      {steps.length === 0 ? <span className="h-full flex-1 rounded-sm bg-line" /> : null}
      {steps.map((isDone, index) => (
        <span
          key={index}
          className="h-full flex-1 rounded-sm"
          style={{ background: isDone ? "var(--brand)" : "var(--color-line)" }}
        />
      ))}
    </div>
  );
}

export function PageHeader({ title, children, back }: { title: string; children?: ReactNode; back?: ReactNode }) {
  return (
    <div className="mb-6">
      {back}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {children}
      </div>
    </div>
  );
}

export function Field({
  label,
  hint,
  optional,
  children,
  className = "",
}: {
  label: string;
  hint?: string;
  optional?: string;
  children: ReactNode;
  className?: string;
}) {
  // Wrapping the control in the label ties them together without needing unique ids.
  return (
    <label className={`block ${className}`}>
      <span className="label">
        {label}
        {optional ? <span className="ml-1.5 font-normal text-muted">({optional})</span> : null}
      </span>
      {children}
      {hint ? <span className="hint block">{hint}</span> : null}
    </label>
  );
}

/** Sets `lang` for the subtree, because the document-level `lang` is static. */
export function LocaleScope({ locale, children, className }: { locale: Locale; children: ReactNode; className?: string }) {
  return (
    <div lang={locale} className={className}>
      {children}
    </div>
  );
}

export function PageLoading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="appear-late px-6 py-16 text-sm text-muted" role="status">
      {label}
    </div>
  );
}
