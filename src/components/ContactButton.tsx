"use client";

import { useId, useRef, type ReactNode } from "react";
import { CopyButton } from "@/components/CopyButton";
import { useI18n } from "@/components/I18nProvider";
import { SUPPORT_EMAIL } from "@/lib/support";

/** Opens the "Contact us" dialog: the support address, with copy and mail-app buttons. */
export function ContactButton({ className = "btn-secondary", children }: { className?: string; children?: ReactNode }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        {children ?? t("nav.contact")}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        data-testid="contact-dialog"
        className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface p-5 text-left text-sm text-ink shadow-xl backdrop:bg-ink/40"
        // A click on the backdrop lands on the dialog element itself.
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <h2 id={titleId} className="text-lg font-semibold">
          {t("nav.contact")}
        </h2>
        <p className="mt-2 text-muted">{t("contact.body")}</p>
        <p className="mt-4 rounded-md border border-line bg-page px-3 py-2.5">
          <a href={`mailto:${SUPPORT_EMAIL}`} className="link text-base break-all" data-testid="support-email">
            {SUPPORT_EMAIL}
          </a>
        </p>
        <p className="hint">{t("contact.hint")}</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <form method="dialog">
            <button type="submit" className="btn-quiet">
              {t("common.close")}
            </button>
          </form>
          <CopyButton value={SUPPORT_EMAIL} label={t("contact.copy")} copiedLabel={t("common.copied")} />
          <a href={`mailto:${SUPPORT_EMAIL}`} className="btn-primary">
            {t("contact.send")}
          </a>
        </div>
      </dialog>
    </>
  );
}
