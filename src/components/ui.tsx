import type { ReactNode } from "react";
import { I18nProvider } from "@/components/I18nProvider";
import { dictionaries, type Locale } from "@/lib/i18n/dictionaries";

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
        <h1 className="min-w-0 text-2xl font-semibold tracking-tight">{title}</h1>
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

/**
 * Wraps a page in its language: sets `lang` for the subtree (the document-level
 * `lang` is static) and hands the active dictionary to client components.
 */
export function LocaleScope({ locale, children, className }: { locale: Locale; children: ReactNode; className?: string }) {
  return (
    <I18nProvider locale={locale} messages={dictionaries[locale]}>
      <div lang={locale} className={className}>
        {children}
      </div>
    </I18nProvider>
  );
}

export function PageLoading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="appear-late px-6 py-16 text-sm text-muted" role="status">
      {label}
    </div>
  );
}
