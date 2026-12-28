import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  addChecklistItemAction,
  addInvoiceAction,
  addMilestoneAction,
  archiveProjectAction,
  checklistItemAction,
  duplicateProjectAction,
  invoiceAction,
  milestoneAction,
  portalLinkAction,
  restoreProjectAction,
} from "@/app/dashboard/actions";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { CopyButton } from "@/components/CopyButton";
import { Field, PageLoading, ProgressTrack } from "@/components/ui";
import { getDb } from "@/db";
import { CHECKLIST_TYPES, INVOICE_KINDS, INVOICE_STATUSES, type Invoice } from "@/db/schema";
import { getBaseUrl, requireUser } from "@/lib/auth/session";
import type { Locale, Translator } from "@/lib/i18n/dictionaries";
import { getI18n } from "@/lib/i18n/server";
import { EXPIRY_PRESETS, linkState, portalPath } from "@/lib/portal-links";
import { isOverdue } from "@/lib/progress";
import { ServiceError } from "@/lib/services/errors";
import { getProjectBundle, type ProjectBundle } from "@/lib/services/projects";
import { amountInputValue, CURRENCIES, dateInputValue, defaultCurrency, formatDate, formatMoney } from "@/lib/validation";

export const metadata: Metadata = { title: "Project" };

export default function ProjectPage({ params }: PageProps<"/dashboard/projects/[id]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <ProjectDetail params={params} />
    </Suspense>
  );
}

async function ProjectDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { agency } = await requireUser();
  const { locale, t } = await getI18n();

  let bundle: ProjectBundle;
  try {
    bundle = await getProjectBundle(await getDb(), agency.id, id);
  } catch (error) {
    if (error instanceof ServiceError && error.code === "notFound") notFound();
    throw error;
  }

  const { project, client, progress } = bundle;
  const archived = project.status === "archived";
  const steps = [...bundle.checklist.map((item) => item.status === "done"), ...bundle.milestones.map((m) => m.status === "approved")];
  const stepsLabel = t("dash.stepsDone", { done: progress.overall.done, total: progress.overall.total });

  return (
    <>
      <Link href="/dashboard" className="mb-2 inline-block text-sm text-muted hover:underline">
        {t("common.back")}
      </Link>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{project.name}</h1>
          <p className="text-muted">{client.name}</p>
        </div>
        <div className="w-full max-w-xs">
          <ProgressTrack steps={steps} label={stepsLabel} />
          <p className="mt-1.5 text-[13px] text-muted tabular-nums" data-testid="project-progress">
            {progress.overall.percent}% <span aria-hidden="true">/</span> {stepsLabel}
          </p>
        </div>
      </div>

      {project.isSample && !archived ? (
        <section className="mb-6 rounded-lg border border-accent bg-accent-soft px-5 py-4" aria-labelledby="sample-heading" data-testid="sample-banner">
          <h2 id="sample-heading" className="font-semibold text-accent-strong">
            {t("proj.sample.title")}
          </h2>
          <p className="mt-1 max-w-[78ch] text-sm">{t("proj.sample.body")}</p>
          {bundle.link && linkState(bundle.link) === "active" ? (
            <p className="mt-3">
              <a href={portalPath(bundle.link.token)} target="_blank" rel="noreferrer" className="btn-primary" data-testid="sample-open-portal">
                {t("proj.sample.open")}
              </a>
            </p>
          ) : null}
          <p className="mt-3 max-w-[78ch] text-[13px] text-muted">{t("proj.sample.room")}</p>
        </section>
      ) : null}

      {archived ? (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-strong bg-wait-soft px-5 py-3">
          <p className="text-sm text-wait">{t("proj.archivedBanner")}</p>
          <ActionForm action={restoreProjectAction}>
            <input type="hidden" name="projectId" value={project.id} />
            <SubmitButton variant="secondary">{t("proj.restore")}</SubmitButton>
          </ActionForm>
        </div>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <PortalLinkPanel bundle={bundle} baseUrl={await getBaseUrl()} t={t} locale={locale} />
          <ChecklistPanel bundle={bundle} t={t} />
          <MilestonesPanel bundle={bundle} t={t} locale={locale} />
          <InvoicesPanel bundle={bundle} t={t} locale={locale} />
        </div>

        <aside className="panel" aria-labelledby="manage-heading">
          <div className="panel-header">
            <h2 id="manage-heading" className="panel-title">
              {t("proj.manage.title")}
            </h2>
          </div>
          <div className="space-y-6 p-5">
            <ActionForm action={duplicateProjectAction} label={t("proj.duplicate.title")} className="space-y-3">
              <h3 className="text-sm font-semibold">{t("proj.duplicate.title")}</h3>
              <p className="text-[13px] text-muted">{t("proj.duplicate.help")}</p>
              <input type="hidden" name="projectId" value={project.id} />
              <Field label={t("new.projectName")}>
                <input className="field" name="projectName" maxLength={160} required />
              </Field>
              <Field label={t("new.clientName")} optional={t("common.optional")} hint={t("proj.duplicate.clientHint")}>
                <input className="field" name="clientName" maxLength={160} />
              </Field>
              <SubmitButton variant="secondary">{t("proj.duplicate.submit")}</SubmitButton>
            </ActionForm>

            {archived ? null : (
              <ActionForm action={archiveProjectAction} className="border-t border-line pt-5">
                <input type="hidden" name="projectId" value={project.id} />
                <p className="mb-3 text-[13px] text-muted">{t("proj.archiveHelp")}</p>
                <SubmitButton variant="danger">{t("proj.archive")}</SubmitButton>
              </ActionForm>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}

type PanelProps = { bundle: ProjectBundle; t: Translator };

function PortalLinkPanel({ bundle, baseUrl, t, locale }: PanelProps & { baseUrl: string; locale: Locale }) {
  const { link, project } = bundle;
  const state = link ? linkState(link) : "none";
  const url = link ? `${baseUrl}${portalPath(link.token)}` : "";
  const live = state === "active";

  return (
    <section className="panel" aria-labelledby="portal-heading">
      <div className="panel-header">
        <h2 id="portal-heading" className="panel-title">
          {t("proj.portal.title")}
        </h2>
        <span className={live ? "badge-done" : "badge-danger"} data-testid="link-state">
          {t(`link.${state}`)}
        </span>
      </div>
      <div className="space-y-4 p-5">
        {live && link ? (
          <>
            <div className="flex flex-wrap gap-2">
              <input
                readOnly
                value={url}
                aria-label={t("proj.portal.title")}
                data-testid="portal-url"
                className="field min-w-0 flex-1 font-mono text-[13px]"
              />
              <CopyButton value={url} label={t("common.copy")} copiedLabel={t("common.copied")} />
              <a href={url} target="_blank" rel="noreferrer" className="btn-secondary">
                {t("proj.portal.open")}
              </a>
            </div>
            <p className="text-[13px] text-muted">
              {link.expiresAt ? t("proj.portal.expires", { date: formatDate(link.expiresAt, locale) }) : t("proj.portal.never")}
              {". "}
              {t("proj.portal.help")}
            </p>
          </>
        ) : (
          <p className="text-sm text-muted">
            {state === "expired" && link?.expiresAt ? `${t("proj.portal.expiredOn", { date: formatDate(link.expiresAt, locale) })}. ` : null}
            {t("proj.portal.revokedHelp")}
          </p>
        )}

        <ActionForm action={portalLinkAction} label={t("proj.portal.title")} className="border-t border-line pt-4">
          <input type="hidden" name="projectId" value={project.id} />
          <div className="flex flex-wrap items-end gap-2">
            <Field label={t("proj.portal.expiry")} className="w-40">
              <select className="field" name="expiry" defaultValue="never">
                {EXPIRY_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {t(`proj.portal.expiry.${preset}`)}
                  </option>
                ))}
              </select>
            </Field>
            {live ? (
              <SubmitButton variant="secondary" name="intent" value="expiry">
                {t("proj.portal.setExpiry")}
              </SubmitButton>
            ) : null}
            <SubmitButton variant="secondary" name="intent" value="reissue">
              {t("proj.portal.reissue")}
            </SubmitButton>
            {live ? (
              <SubmitButton variant="danger" name="intent" value="revoke">
                {t("proj.portal.revoke")}
              </SubmitButton>
            ) : null}
          </div>
        </ActionForm>
      </div>
    </section>
  );
}

function ChecklistPanel({ bundle, t }: PanelProps) {
  const { checklist, project, progress } = bundle;
  return (
    <section className="panel" aria-labelledby="checklist-heading">
      <div className="panel-header">
        <h2 id="checklist-heading" className="panel-title">
          {t("proj.checklist.title")}
        </h2>
        <span className="text-[13px] text-muted tabular-nums">
          {progress.onboarding.done} / {progress.onboarding.total}
        </span>
      </div>
      {checklist.length === 0 ? <p className="px-5 py-5 text-sm text-muted">{t("proj.checklist.empty")}</p> : null}
      <ul className="divide-y divide-line">
        {checklist.map((item) => (
          <li key={item.id} className="px-5 py-3.5" data-testid="checklist-item">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium">{item.title}</p>
                <p className="text-[13px] text-muted">{t(`item.type.${item.type}`)}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className={item.status === "done" ? "badge-done" : "badge-wait"}>{t(`item.status.${item.status}`)}</span>
                <ActionForm action={checklistItemAction} label={item.title} className="flex gap-1">
                  <input type="hidden" name="itemId" value={item.id} />
                  {item.status === "done" ? (
                    <SubmitButton variant="quiet" name="intent" value="reopen">
                      {t("item.reopen")}
                    </SubmitButton>
                  ) : null}
                  <SubmitButton variant="quiet" name="intent" value="delete">
                    {t("common.delete")}
                  </SubmitButton>
                </ActionForm>
              </div>
            </div>
            {item.responseText ? (
              <blockquote className="mt-2 border-l-2 border-line-strong pl-3 text-sm whitespace-pre-wrap">
                <span className="sr-only">{t("item.answer")}: </span>
                {item.responseText}
              </blockquote>
            ) : null}
            {item.uploads.length > 0 ? (
              <ul className="mt-2 space-y-1 text-sm">
                {item.uploads.map((upload) => (
                  <li key={upload.id}>
                    <a href={`/api/files/${upload.id}`} className="link">
                      {upload.fileName}
                    </a>{" "}
                    <span className="text-[13px] text-muted tabular-nums">{Math.max(1, Math.round(upload.size / 1024))} KB</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
      <details className="border-t border-line px-5 py-3.5">
        <summary className="cursor-pointer text-sm font-medium text-accent">{t("proj.checklist.add")}</summary>
        <ActionForm action={addChecklistItemAction} label={t("proj.checklist.add")} className="mt-4 space-y-3">
          <input type="hidden" name="projectId" value={project.id} />
          <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
            <Field label={t("proj.checklist.itemTitle")}>
              <input className="field" name="title" maxLength={200} required />
            </Field>
            <Field label={t("proj.checklist.itemType")}>
              <select className="field" name="type" defaultValue="file">
                {CHECKLIST_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(`item.type.${type}`)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label={t("proj.checklist.itemDescription")} optional={t("common.optional")}>
            <input className="field" name="description" maxLength={1000} />
          </Field>
          <SubmitButton variant="secondary">{t("common.add")}</SubmitButton>
        </ActionForm>
      </details>
    </section>
  );
}

function MilestonesPanel({ bundle, t, locale }: PanelProps & { locale: Locale }) {
  const { milestones, project, progress } = bundle;
  const badge = { upcoming: "badge-neutral", in_review: "badge-wait", approved: "badge-done", revision_requested: "badge-danger" } as const;

  return (
    <section className="panel" aria-labelledby="milestones-heading">
      <div className="panel-header">
        <h2 id="milestones-heading" className="panel-title">
          {t("proj.milestones.title")}
        </h2>
        <span className="text-[13px] text-muted tabular-nums">
          {progress.delivery.done} / {progress.delivery.total}
        </span>
      </div>
      {milestones.length === 0 ? <p className="px-5 py-5 text-sm text-muted">{t("proj.milestones.empty")}</p> : null}
      <ul className="divide-y divide-line">
        {milestones.map((milestone) => (
          <li key={milestone.id} className="px-5 py-4" data-testid="milestone">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold">{milestone.title}</h3>
                {milestone.description ? <p className="text-[13px] text-muted">{milestone.description}</p> : null}
              </div>
              <span className={badge[milestone.status]} data-testid="milestone-status">
                {t(`milestone.status.${milestone.status}`)}
              </span>
            </div>

            <ActionForm action={milestoneAction} label={milestone.title} className="mt-3 space-y-3">
              <input type="hidden" name="milestoneId" value={milestone.id} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("milestone.deliverableUrl")}>
                  <input
                    className="field"
                    type="url"
                    name="deliverableUrl"
                    placeholder="https://"
                    defaultValue={milestone.deliverableUrl ?? ""}
                  />
                </Field>
                <Field label={t("milestone.note")}>
                  <input className="field" name="note" maxLength={5000} defaultValue={milestone.note ?? ""} />
                </Field>
              </div>
              <div className="flex flex-wrap gap-2">
                {milestone.status === "approved" ? null : (
                  <SubmitButton name="intent" value="request">
                    {t("milestone.requestApproval")}
                  </SubmitButton>
                )}
                <SubmitButton variant="secondary" name="intent" value="save">
                  {t("milestone.save")}
                </SubmitButton>
                <SubmitButton variant="quiet" name="intent" value="delete">
                  {t("common.delete")}
                </SubmitButton>
              </div>
            </ActionForm>

            {milestone.feedback.length > 0 ? (
              <div className="mt-3">
                <h4 className="text-[13px] font-medium text-muted">{t("milestone.history")}</h4>
                <ol className="mt-1 space-y-1 text-sm" data-testid="milestone-history">
                  {milestone.feedback.map((entry) => (
                    <li key={entry.id}>
                      <span className="text-muted tabular-nums">{formatDate(entry.createdAt, locale)}</span> {t(`feedback.${entry.action}`)}
                      {entry.comment ? (
                        <blockquote className="mt-1 border-l-2 border-line-strong pl-3 whitespace-pre-wrap">{entry.comment}</blockquote>
                      ) : null}
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <details className="border-t border-line px-5 py-3.5">
        <summary className="cursor-pointer text-sm font-medium text-accent">{t("proj.milestones.add")}</summary>
        <ActionForm action={addMilestoneAction} label={t("proj.milestones.add")} className="mt-4 space-y-3">
          <input type="hidden" name="projectId" value={project.id} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("proj.milestones.milestoneTitle")}>
              <input className="field" name="title" maxLength={200} required />
            </Field>
            <Field label={t("proj.milestones.milestoneDescription")} optional={t("common.optional")}>
              <input className="field" name="description" maxLength={1000} />
            </Field>
          </div>
          <SubmitButton variant="secondary">{t("common.add")}</SubmitButton>
        </ActionForm>
      </details>
    </section>
  );
}

function InvoiceFields({ invoice, t, defaultCurrency }: { invoice?: Invoice; t: Translator; defaultCurrency: string }) {
  const currency = invoice?.currency ?? defaultCurrency;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-[1fr_130px_130px_100px]">
        <Field label={t("invoice.label")}>
          <input className="field" name="label" maxLength={160} required defaultValue={invoice?.label ?? ""} />
        </Field>
        <Field label={t("invoice.kind")}>
          <select className="field" name="kind" defaultValue={invoice?.kind ?? "other"}>
            {INVOICE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {t(`invoice.kind.${kind}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("invoice.amount")}>
          <input
            className="field tabular-nums"
            name="amount"
            inputMode="decimal"
            required
            defaultValue={invoice ? amountInputValue(invoice.amountMinor, currency) : ""}
          />
        </Field>
        <Field label={t("invoice.currency")}>
          <select className="field" name="currency" defaultValue={currency}>
            {CURRENCIES.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-[150px_170px_1fr]">
        <Field label={t("invoice.status")}>
          <select className="field" name="status" defaultValue={invoice?.status ?? "scheduled"}>
            {INVOICE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(`invoice.status.${status}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("invoice.dueDate")}>
          <input className="field" type="date" name="dueDate" defaultValue={dateInputValue(invoice?.dueDate ?? null)} />
        </Field>
        <Field label={t("invoice.paymentUrl")}>
          <input className="field" type="url" name="paymentUrl" placeholder="https://" defaultValue={invoice?.paymentUrl ?? ""} />
        </Field>
      </div>
    </>
  );
}

function InvoicesPanel({ bundle, t, locale }: PanelProps & { locale: Locale }) {
  const { invoices, project } = bundle;
  const initialCurrency = invoices[0]?.currency ?? defaultCurrency(locale);

  return (
    <section className="panel" aria-labelledby="invoices-heading">
      <div className="panel-header">
        <h2 id="invoices-heading" className="panel-title">
          {t("proj.invoices.title")}
        </h2>
      </div>
      {invoices.length === 0 ? <p className="px-5 py-5 text-sm text-muted">{t("proj.invoices.empty")}</p> : null}
      <ul className="divide-y divide-line">
        {invoices.map((invoice) => {
          const overdue = isOverdue(invoice);
          return (
            <li key={invoice.id} className="px-5 py-4" data-testid="invoice">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h3 className="min-w-0 text-sm font-semibold">
                  {invoice.label}{" "}
                  <span className="font-normal text-muted tabular-nums">{formatMoney(invoice.amountMinor, invoice.currency, locale)}</span>
                </h3>
                <span className={overdue ? "badge-danger" : invoice.status === "paid" ? "badge-done" : invoice.status === "due" ? "badge-wait" : "badge-neutral"}>
                  {t(overdue ? "invoice.status.overdue" : `invoice.status.${invoice.status}`)}
                </span>
              </div>
              <ActionForm action={invoiceAction} label={invoice.label} className="space-y-3">
                <input type="hidden" name="invoiceId" value={invoice.id} />
                <InvoiceFields invoice={invoice} t={t} defaultCurrency={initialCurrency} />
                <div className="flex gap-2">
                  <SubmitButton variant="secondary" name="intent" value="save">
                    {t("invoice.save")}
                  </SubmitButton>
                  <SubmitButton variant="quiet" name="intent" value="delete">
                    {t("common.delete")}
                  </SubmitButton>
                </div>
              </ActionForm>
            </li>
          );
        })}
      </ul>
      <details className="border-t border-line px-5 py-3.5">
        <summary className="cursor-pointer text-sm font-medium text-accent">{t("proj.invoices.add")}</summary>
        <ActionForm action={addInvoiceAction} label={t("proj.invoices.add")} className="mt-4 space-y-3">
          <input type="hidden" name="projectId" value={project.id} />
          <InvoiceFields t={t} defaultCurrency={initialCurrency} />
          <SubmitButton variant="secondary">{t("common.add")}</SubmitButton>
        </ActionForm>
      </details>
    </section>
  );
}
