import type { Metadata } from "next";
import Link from "next/link";
import { io } from "next/cache";
import { Suspense, type CSSProperties } from "react";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { LocaleScope, PageLoading, ProgressTrack, Wordmark } from "@/components/ui";
import { getDb } from "@/db";
import type { Locale, Translator } from "@/lib/i18n/dictionaries";
import { getI18n } from "@/lib/i18n/server";
import { hasCustomBranding } from "@/lib/plans";
import { portalPath } from "@/lib/portal-links";
import { isOverdue } from "@/lib/progress";
import { resolvePortal } from "@/lib/services/portal";
import { loadProjectBundle, type ProjectBundle } from "@/lib/services/projects";
import { formatDate, formatMoney, isHexColor, readableTextOn, safeHttpUrl } from "@/lib/validation";
import { checklistItemPortalAction, milestoneDecisionAction } from "./actions";

// The URL is the credential: keep it out of search engines and out of the
// Referer header sent to deliverable and payment links.
export const metadata: Metadata = {
  title: "Client portal",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const TABS = ["onboarding", "milestones", "invoices"] as const;
type Tab = (typeof TABS)[number];

export default function PortalPage({ params, searchParams }: PageProps<"/p/[token]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Portal params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Portal({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const requestedTab = (await searchParams).tab;
  const tab: Tab = TABS.find((candidate) => candidate === requestedTab) ?? "onboarding";
  const { locale, t } = await getI18n();

  // Whether the link is still valid depends on the current time and live data,
  // so it is decided on the real request, never during a prefetch.
  await io();
  const db = await getDb();
  const access = await resolvePortal(db, token);
  if (!access.ok) {
    return (
      <LocaleScope locale={locale} className="mx-auto w-full max-w-lg flex-1 px-6 py-20">
        <div className="mb-8 flex items-center justify-between">
          <Wordmark />
          <LanguageSwitcher />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("portal.unavailable.title")}</h1>
        <p className="mt-3 text-muted" data-testid="portal-unavailable" data-reason={access.reason}>
          {t(`portal.unavailable.${access.reason}`, { agency: access.agencyName ?? "" })}
        </p>
      </LocaleScope>
    );
  }

  const { agency, project } = access;
  const bundle = await loadProjectBundle(db, project);
  const { progress } = bundle;

  // White-label: the agency's own logo and color replace ClientPort's on the Agency plan.
  const branded = hasCustomBranding(agency.planTier);
  const brandColor = branded && isHexColor(agency.brandColor) ? agency.brandColor : null;
  const logoUrl = branded ? safeHttpUrl(agency.logoUrl) : null;
  const brandStyle = brandColor
    ? // The brand color may be too light to read as text, so links fall back to the ink color.
      ({ "--brand": brandColor, "--brand-contrast": readableTextOn(brandColor), "--link-color": "var(--color-ink)" } as CSSProperties)
    : undefined;

  const steps = [...bundle.checklist.map((item) => item.status === "done"), ...bundle.milestones.map((m) => m.status === "approved")];
  const progressLabel = t("portal.progress", { done: progress.overall.done, total: progress.overall.total });
  const counts: Record<Tab, number> = {
    onboarding: bundle.checklist.filter((item) => item.status === "pending").length,
    milestones: bundle.milestones.filter((m) => m.status === "in_review").length,
    invoices: bundle.invoices.filter((invoice) => invoice.status === "due").length,
  };

  return (
    <LocaleScope locale={locale} className="flex flex-1 flex-col">
      <div style={brandStyle} className="flex flex-1 flex-col" data-testid="portal" data-branded={brandColor ? "true" : "false"}>
        <header className="border-b border-line bg-surface">
          <div className="mx-auto max-w-3xl px-6 pt-5">
            <div className="flex items-center justify-between gap-4">
              <div className="flex min-w-0 items-center gap-3">
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- agency-supplied URL on an arbitrary host
                  <img src={logoUrl} alt="" className="h-8 w-auto max-w-32 object-contain" referrerPolicy="no-referrer" />
                ) : null}
                <span className="truncate text-sm font-semibold" data-testid="portal-agency">
                  {agency.name}
                </span>
              </div>
              <LanguageSwitcher />
            </div>

            <h1 className="mt-6 text-2xl font-semibold tracking-tight">{project.name}</h1>
            <p className="text-muted">{t("portal.for", { client: bundle.client.name })}</p>

            <div className="mt-5 max-w-md">
              <ProgressTrack steps={steps} label={progressLabel} />
              <p className="mt-2 text-sm text-muted tabular-nums" data-testid="portal-progress">
                <span className="font-semibold text-ink">{progress.overall.percent}%</span> <span aria-hidden="true">/</span> {progressLabel}
              </p>
            </div>

            <nav aria-label={t("portal.sections")} className="mt-6 flex gap-6 text-sm">
              {TABS.map((entry) => (
                <Link
                  key={entry}
                  href={`${portalPath(token)}?tab=${entry}`}
                  aria-current={entry === tab ? "page" : undefined}
                  className={`-mb-px border-b-2 pb-3 font-medium ${
                    entry === tab ? "border-(--brand) text-ink" : "border-transparent text-muted hover:text-ink"
                  }`}
                >
                  {t(`portal.tab.${entry}`)}
                  {counts[entry] > 0 ? <span className="badge-wait ml-2 tabular-nums">{counts[entry]}</span> : null}
                </Link>
              ))}
            </nav>
          </div>
        </header>

        <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-8">
          {tab === "onboarding" ? <OnboardingTab bundle={bundle} token={token} agencyName={agency.name} t={t} /> : null}
          {tab === "milestones" ? <MilestonesTab bundle={bundle} token={token} agencyName={agency.name} t={t} locale={locale} /> : null}
          {tab === "invoices" ? <InvoicesTab bundle={bundle} t={t} locale={locale} /> : null}
        </main>

        {brandColor || logoUrl ? null : (
          <footer className="mx-auto w-full max-w-3xl px-6 pb-8 text-[13px] text-muted">{t("portal.poweredBy")}</footer>
        )}
      </div>
    </LocaleScope>
  );
}

type TabProps = { bundle: ProjectBundle; token: string; agencyName: string; t: Translator };

function OnboardingTab({ bundle, token, agencyName, t }: TabProps) {
  if (bundle.checklist.length === 0) return <p className="text-muted">{t("portal.onboarding.empty", { agency: agencyName })}</p>;
  return (
    <>
      <p className="mb-5 max-w-[60ch] text-muted">{t("portal.onboarding.intro")}</p>
      <ul className="space-y-3">
        {bundle.checklist.map((item) => {
          const done = item.status === "done";
          return (
            <li key={item.id} className="panel p-5" data-testid="portal-item" data-status={item.status}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-semibold">{item.title}</h2>
                  {item.description ? <p className="mt-0.5 text-sm text-muted">{item.description}</p> : null}
                </div>
                <span className={done ? "badge-done" : "badge-wait"}>{done ? t("portal.item.done") : t("portal.item.todo")}</span>
              </div>

              {item.uploads.length > 0 ? (
                <ul className="mt-3 space-y-1 text-sm">
                  {item.uploads.map((upload) => (
                    <li key={upload.id}>
                      <a href={`/api/files/${upload.id}?token=${token}`} className="link">
                        {upload.fileName}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}

              <ActionForm action={checklistItemPortalAction} label={item.title} className="mt-4">
                <input type="hidden" name="token" value={token} />
                <input type="hidden" name="itemId" value={item.id} />
                {item.type === "file" ? (
                  <div className="flex flex-wrap items-end gap-3">
                    <label className="block w-full min-w-0 sm:w-auto sm:flex-1">
                      <span className="label">{t("portal.item.chooseFile")}</span>
                      <input
                        type="file"
                        name="file"
                        required
                        className="block w-full text-sm file:mr-3 file:cursor-pointer file:rounded-md file:border file:border-solid file:border-line-strong file:bg-surface file:px-3 file:py-1.5 file:text-sm file:font-medium"
                      />
                      <span className="hint block">{t("portal.item.maxSize")}</span>
                    </label>
                    <SubmitButton variant={done ? "secondary" : "primary"} name="intent" value="upload">
                      {done ? t("portal.item.uploadAnother") : t("portal.item.upload")}
                    </SubmitButton>
                  </div>
                ) : null}
                {item.type === "text" ? (
                  <div className="space-y-3">
                    <label className="block">
                      <span className="label">{t("portal.item.answer")}</span>
                      <textarea className="field" name="answer" rows={3} maxLength={5000} required defaultValue={item.responseText ?? ""} />
                    </label>
                    <SubmitButton variant={done ? "secondary" : "primary"} name="intent" value="text">
                      {done ? t("portal.item.updateText") : t("portal.item.submitText")}
                    </SubmitButton>
                  </div>
                ) : null}
                {item.type === "confirm" && !done ? (
                  <SubmitButton name="intent" value="confirm">
                    {t("portal.item.confirm")}
                  </SubmitButton>
                ) : null}
              </ActionForm>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function MilestonesTab({ bundle, token, agencyName, t, locale }: TabProps & { locale: Locale }) {
  if (bundle.milestones.length === 0) return <p className="text-muted">{t("portal.milestones.empty")}</p>;
  const badge = { upcoming: "badge-neutral", in_review: "badge-wait", approved: "badge-done", revision_requested: "badge-neutral" } as const;

  return (
    <>
      <p className="mb-5 max-w-[60ch] text-muted">{t("portal.milestones.intro")}</p>
      <ol className="space-y-3">
        {bundle.milestones.map((milestone) => {
          const deliverableUrl = safeHttpUrl(milestone.deliverableUrl);
          const lastRevision = milestone.feedback.findLast((entry) => entry.action === "revision_requested");
          const sent = milestone.status !== "upcoming";
          return (
            <li key={milestone.id} className="panel p-5" data-testid="portal-milestone" data-status={milestone.status}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-semibold">{milestone.title}</h2>
                  {milestone.description ? <p className="mt-0.5 text-sm text-muted">{milestone.description}</p> : null}
                </div>
                <span className={badge[milestone.status]}>{t(`portal.milestone.status.${milestone.status}`)}</span>
              </div>

              {sent ? null : <p className="mt-3 text-sm text-muted">{t("portal.milestone.upcoming")}</p>}

              {sent && (deliverableUrl || milestone.note) ? (
                <div className="mt-4 space-y-2 border-t border-line pt-4 text-sm">
                  {milestone.note ? (
                    <p>
                      <span className="text-muted">{t("portal.milestone.noteFrom", { agency: agencyName })}: </span>
                      <span className="whitespace-pre-wrap">{milestone.note}</span>
                    </p>
                  ) : null}
                  {deliverableUrl ? (
                    <a href={deliverableUrl} target="_blank" rel="noreferrer noopener" className="link">
                      {t("portal.milestone.deliverable")}
                    </a>
                  ) : null}
                </div>
              ) : null}

              {milestone.status === "in_review" ? (
                <div className="mt-4 grid grid-cols-1 gap-4 border-t border-line pt-4 sm:grid-cols-[auto_1fr] sm:items-start">
                  <ActionForm action={milestoneDecisionAction} label={`${t("portal.milestone.approve")}: ${milestone.title}`}>
                    <input type="hidden" name="token" value={token} />
                    <input type="hidden" name="milestoneId" value={milestone.id} />
                    <SubmitButton name="intent" value="approve">
                      {t("portal.milestone.approve")}
                    </SubmitButton>
                  </ActionForm>
                  <ActionForm
                    action={milestoneDecisionAction}
                    label={`${t("portal.milestone.requestRevision")}: ${milestone.title}`}
                    className="space-y-2"
                  >
                    <input type="hidden" name="token" value={token} />
                    <input type="hidden" name="milestoneId" value={milestone.id} />
                    <label className="block">
                      <span className="label">{t("portal.milestone.comment")}</span>
                      <textarea className="field" name="comment" rows={2} maxLength={5000} required />
                    </label>
                    <SubmitButton variant="secondary" name="intent" value="revision">
                      {t("portal.milestone.requestRevision")}
                    </SubmitButton>
                  </ActionForm>
                </div>
              ) : null}

              {milestone.status === "approved" && milestone.decidedAt ? (
                <p className="mt-4 border-t border-line pt-4 text-sm text-muted">
                  {t("portal.milestone.approvedOn", { date: formatDate(milestone.decidedAt, locale) })}
                </p>
              ) : null}

              {milestone.status === "revision_requested" ? (
                <div className="mt-4 border-t border-line pt-4 text-sm">
                  <p className="text-muted">{t("portal.milestone.revisionSent", { agency: agencyName })}</p>
                  {lastRevision?.comment ? (
                    <blockquote className="mt-2 border-l-2 border-line-strong pl-3 whitespace-pre-wrap">
                      <span className="sr-only">{t("portal.milestone.yourComment")}: </span>
                      {lastRevision.comment}
                    </blockquote>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
    </>
  );
}

function InvoicesTab({ bundle, t, locale }: { bundle: ProjectBundle; t: Translator; locale: Locale }) {
  if (bundle.invoices.length === 0) return <p className="text-muted">{t("portal.invoices.empty")}</p>;
  return (
    <>
      <p className="mb-5 text-muted">{t("portal.invoices.intro")}</p>
      <ul className="panel divide-y divide-line">
        {bundle.invoices.map((invoice) => {
          const overdue = isOverdue(invoice);
          const paymentUrl = invoice.status === "due" ? safeHttpUrl(invoice.paymentUrl) : null;
          return (
            <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4" data-testid="portal-invoice">
              <div className="min-w-0">
                <h2 className="font-semibold">{invoice.label}</h2>
                <p className="text-sm text-muted">
                  {t(`invoice.kind.${invoice.kind}`)}
                  {invoice.status === "paid" && invoice.paidAt ? `, ${t("portal.invoice.paidOn", { date: formatDate(invoice.paidAt, locale) })}` : null}
                  {invoice.status !== "paid" && invoice.dueDate ? `, ${t("portal.invoice.dueOn", { date: formatDate(invoice.dueDate, locale) })}` : null}
                </p>
              </div>
              <div className="flex items-center gap-4">
                <span className="font-semibold tabular-nums">{formatMoney(invoice.amountMinor, invoice.currency, locale)}</span>
                <span className={overdue ? "badge-danger" : invoice.status === "paid" ? "badge-done" : invoice.status === "due" ? "badge-wait" : "badge-neutral"}>
                  {t(overdue ? "invoice.status.overdue" : `invoice.status.${invoice.status}`)}
                </span>
                {paymentUrl ? (
                  <a href={paymentUrl} target="_blank" rel="noreferrer noopener" className="btn-primary">
                    {t("portal.invoice.pay")}
                  </a>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
