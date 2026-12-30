"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import { helpContext, helpTipKeys } from "@/lib/support";

/**
 * "?" in the dashboard header: three tips for the screen the user is on and a
 * link to the full guide. The panel is positioned against the header row (the
 * nearest `relative` ancestor), so it stays inside the screen on phones.
 */
export function HelpButton() {
  const { t } = useI18n();
  const context = helpContext(usePathname());
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  return (
    <div ref={root}>
      <button
        type="button"
        className="btn-quiet"
        aria-label={t("nav.help")}
        aria-expanded={open}
        aria-controls="help-panel"
        data-testid="help-button"
        onClick={() => setOpen((value) => !value)}
      >
        <span aria-hidden="true" className="flex size-5 items-center justify-center rounded-full border border-current text-xs leading-none font-semibold">
          ?
        </span>
        <span className="hidden sm:inline">{t("nav.help")}</span>
      </button>
      {open && (
        <section
          id="help-panel"
          aria-labelledby="help-panel-title"
          data-testid="help-panel"
          data-context={context}
          className="absolute top-full right-4 left-4 z-30 mt-2 rounded-lg border border-line bg-surface p-4 shadow-lg sm:right-6 sm:left-auto sm:w-88"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted">{t("help.title")}</p>
              <h2 id="help-panel-title" className="font-semibold">
                {t(`help.${context}.title`)}
              </h2>
            </div>
            <button type="button" className="btn-quiet -mt-1 -mr-2 min-h-8 px-2 text-lg leading-none" aria-label={t("common.close")} onClick={() => setOpen(false)}>
              <span aria-hidden="true">×</span>
            </button>
          </div>
          <ol className="mt-3 space-y-2.5 text-sm">
            {helpTipKeys(context).map((key, index) => (
              <li key={key} className="flex gap-2.5" data-testid="help-tip">
                <span aria-hidden="true" className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent-strong tabular-nums">
                  {index + 1}
                </span>
                <span className="min-w-0">{t(key)}</span>
              </li>
            ))}
          </ol>
          <p className="mt-4 border-t border-line pt-3 text-sm">
            <Link href="/dashboard/guide" className="link" data-testid="help-guide-link" onClick={() => setOpen(false)}>
              {t("help.fullGuide")}
            </Link>
          </p>
        </section>
      )}
    </div>
  );
}
