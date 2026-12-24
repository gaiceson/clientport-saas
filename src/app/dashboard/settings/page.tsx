import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { updateSettingsAction } from "@/app/dashboard/actions";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { Field, PageHeader, PageLoading } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { getI18n } from "@/lib/i18n/server";
import { hasCustomBranding } from "@/lib/plans";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Settings />
    </Suspense>
  );
}

async function Settings() {
  const { agency } = await requireUser();
  const { t } = await getI18n();
  const brandingEnabled = hasCustomBranding(agency.planTier);

  return (
    <div className="max-w-2xl">
      <PageHeader title={t("settings.title")} />
      <ActionForm action={updateSettingsAction} label={t("settings.title")} className="panel space-y-6 p-6">
        <Field label={t("settings.agencyName")}>
          <input className="field" name="name" maxLength={120} required defaultValue={agency.name} />
        </Field>

        <div className="space-y-4 border-t border-line pt-5">
          <h2 className="panel-title">{t("settings.branding.title")}</h2>
          {brandingEnabled ? null : (
            <p className="rounded-md bg-page px-3 py-2 text-sm text-muted" data-testid="branding-locked">
              {t("settings.brandingLocked")}{" "}
              <Link href="/dashboard/billing" className="link">
                {t("settings.seePlans")}
              </Link>
            </p>
          )}
          {/* A disabled fieldset is not submitted, so lower plans never send branding values. */}
          <fieldset className="space-y-4" disabled={!brandingEnabled} aria-label={t("settings.branding.title")}>
          <Field label={t("settings.logoUrl")}>
            <input className="field" type="url" name="logoUrl" placeholder="https://" defaultValue={agency.logoUrl ?? ""} />
          </Field>
          <Field label={t("settings.brandColor")} hint={t("settings.brandColorHint")}>
            <input
              className="field max-w-40 font-mono"
              name="brandColor"
              placeholder="#0B5D4B"
              pattern="#[0-9a-fA-F]{6}"
              maxLength={7}
              defaultValue={agency.brandColor ?? ""}
            />
          </Field>
          </fieldset>
        </div>

        <SubmitButton>{t("common.save")}</SubmitButton>
      </ActionForm>
    </div>
  );
}
