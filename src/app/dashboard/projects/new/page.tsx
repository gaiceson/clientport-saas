import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { createProjectAction } from "@/app/dashboard/actions";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { Field, PageHeader, PageLoading } from "@/components/ui";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { getI18n } from "@/lib/i18n/server";
import { BLANK_TEMPLATE, listClients } from "@/lib/services/projects";
import { TEMPLATES } from "@/lib/templates";
import { CURRENCIES, defaultCurrency } from "@/lib/validation";

export const metadata: Metadata = { title: "New project" };

export default function NewProjectPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <NewProject />
    </Suspense>
  );
}

async function NewProject() {
  const { agency } = await requireUser();
  const { locale, t } = await getI18n();
  const clients = await listClients(await getDb(), agency.id);

  const templates = [
    ...TEMPLATES.map((template) => ({
      key: template.key,
      name: template.name[locale],
      summary: template.summary[locale],
      contents: t("template.contents", { items: template.checklist.length, milestones: template.milestones.length }),
    })),
    { key: BLANK_TEMPLATE, name: t("template.blank.name"), summary: t("template.blank.summary"), contents: "" },
  ];

  return (
    <div className="max-w-2xl">
      <PageHeader
        title={t("new.title")}
        back={
          <Link href="/dashboard" className="mb-2 inline-block text-sm text-muted hover:underline">
            {t("common.back")}
          </Link>
        }
      />
      <ActionForm action={createProjectAction} label={t("new.title")} className="panel space-y-6 p-6">
        <fieldset className="space-y-4">
          <legend className="panel-title mb-3">{t("new.client.legend")}</legend>
          {clients.length > 0 ? (
            <Field label={t("new.client.existing")}>
              <select className="field" name="clientId" defaultValue="">
                <option value="">{t("new.client.createNew")}</option>
                {clients.map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("new.clientName")}>
              <input className="field" name="clientName" maxLength={160} required={clients.length === 0} />
            </Field>
            <Field label={t("new.contactEmail")} optional={t("common.optional")}>
              <input className="field" type="email" name="contactEmail" />
            </Field>
          </div>
        </fieldset>

        <Field label={t("new.projectName")}>
          <input className="field" name="projectName" maxLength={160} required />
        </Field>

        <fieldset>
          <legend className="label">{t("new.template")}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {templates.map((template, index) => (
              <label
                key={template.key}
                className="flex cursor-pointer gap-3 rounded-md border border-line-strong p-3 has-[:checked]:border-accent has-[:checked]:bg-accent-soft"
              >
                <input type="radio" name="templateKey" value={template.key} defaultChecked={index === 0} className="mt-1 accent-accent" />
                <span>
                  <span className="block text-sm font-medium">{template.name}</span>
                  <span className="mt-0.5 block text-[13px] text-muted">{template.summary}</span>
                  {template.contents ? <span className="mt-1 block text-[13px] text-muted">{template.contents}</span> : null}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
          <Field label={t("new.budget")} optional={t("common.optional")} hint={t("new.budgetHint")}>
            <input className="field tabular-nums" name="budget" inputMode="decimal" placeholder="10000" />
          </Field>
          <Field label={t("new.currency")}>
            <select className="field" name="currency" defaultValue={defaultCurrency(locale)}>
              {CURRENCIES.map((currency) => (
                <option key={currency}>{currency}</option>
              ))}
            </select>
          </Field>
        </div>

        <SubmitButton>{t("new.submit")}</SubmitButton>
      </ActionForm>
    </div>
  );
}
