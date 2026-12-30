import { ProgressTrack } from "@/components/ui";
import type { Locale, Translator } from "@/lib/i18n/dictionaries";
import { getTemplate } from "@/lib/templates";

/**
 * A static picture of the client's view, built from the same parts as the real
 * portal. Its two sample rows come from the website template, in the reader's language.
 */
export function PortalPreview({ locale, t, caption }: { locale: Locale; t: Translator; caption: string }) {
  const sample = getTemplate("web");
  return (
    <figure aria-label={caption}>
      <div className="panel overflow-hidden" aria-hidden="true">
        <div className="border-b border-line px-5 py-4">
          <p className="text-sm text-muted">Northwind Studio</p>
          <p className="mt-0.5 font-semibold">Acme website</p>
          <div className="mt-3">
            <ProgressTrack steps={[true, true, true, true, false, false, false, false, false]} label="" />
          </div>
          <p className="mt-2 text-[13px] text-muted">{t("portal.progress", { done: 4, total: 9 })}</p>
        </div>
        <ul className="divide-y divide-line text-sm">
          <li className="flex items-center justify-between gap-3 px-5 py-3">
            <span className="min-w-0">{sample?.checklist[0].title[locale]}</span>
            <span className="badge-done">{t("portal.item.done")}</span>
          </li>
          <li className="px-5 py-3">
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0">{sample?.milestones[0].title[locale]}</span>
              <span className="badge-wait">{t("milestone.status.in_review")}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <span className="btn-primary">{t("portal.milestone.approve")}</span>
              <span className="btn-secondary">{t("portal.milestone.requestRevision")}</span>
            </div>
          </li>
          <li className="flex items-center justify-between gap-3 px-5 py-3">
            <span className="min-w-0">
              {t("invoice.kind.deposit")} <span className="text-muted tabular-nums">$3,000.00</span>
            </span>
            <span className="badge-wait">{t("invoice.status.due")}</span>
          </li>
        </ul>
      </div>
      <figcaption className="mt-3 text-[13px] text-muted">{caption}</figcaption>
    </figure>
  );
}
