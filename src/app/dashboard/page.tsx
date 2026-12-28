import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { PageHeader, PageLoading, ProgressTrack } from "@/components/ui";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { getI18n } from "@/lib/i18n/server";
import { PLANS } from "@/lib/plans";
import { countActivePortals, listProjectOverviews } from "@/lib/services/projects";
import { createSampleProjectAction } from "./actions";

export default function DashboardPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  const { agency } = await requireUser();
  const { t } = await getI18n();
  const db = await getDb();
  const projects = await listProjectOverviews(db, agency.id);
  const activePortals = await countActivePortals(db, agency.id);

  const active = projects.filter((entry) => entry.project.status === "active");
  const averageProgress = active.length
    ? Math.round(active.reduce((sum, entry) => sum + entry.progress.overall.percent, 0) / active.length)
    : 0;
  const waiting = active.flatMap((entry) => entry.pending.map((action) => ({ ...action, project: entry.project, client: entry.client })));
  const limit = PLANS[agency.planTier].portalLimit;

  const stats = [
    { label: t("dash.stat.active"), value: String(active.length) },
    { label: t("dash.stat.progress"), value: `${averageProgress}%` },
    { label: t("dash.stat.waiting"), value: String(waiting.length) },
    {
      label: t("dash.stat.portals"),
      value: limit === null ? t("dash.stat.unlimited", { used: activePortals }) : t("dash.stat.limit", { used: activePortals, limit }),
    },
  ];

  return (
    <>
      <PageHeader title={t("dash.title")}>
        <Link href="/dashboard/projects/new" className="btn-primary">
          {t("dash.newProject")}
        </Link>
      </PageHeader>

      {/* With no projects every number would be zero, so the first screen explains the product instead. */}
      {projects.length === 0 ? null : (
        <dl className="panel grid grid-cols-2 divide-line md:grid-cols-4 md:divide-x" data-testid="dashboard-stats">
          {stats.map((stat) => (
            <div key={stat.label} className="px-5 py-4">
              <dt className="text-[13px] text-muted">{stat.label}</dt>
              <dd className="mt-1 text-xl font-semibold tracking-tight tabular-nums">{stat.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {projects.length === 0 ? (
        <section className="panel px-6 py-8 sm:px-8 sm:py-10" aria-labelledby="onboarding-heading" data-testid="onboarding">
          <h2 id="onboarding-heading" className="text-xl font-semibold tracking-tight">
            {t("dash.empty.title")}
          </h2>
          <p className="mt-2 max-w-[62ch] text-muted" data-testid="onboarding-intro">
            {t("dash.onboarding.intro")}
          </p>
          <ol className="mt-7 grid gap-6 md:grid-cols-3">
            {(["1", "2", "3"] as const).map((step) => (
              <li key={step} className="border-t-2 border-ink pt-3" data-testid="onboarding-step">
                <span className="text-sm font-semibold text-muted tabular-nums">{step}</span>
                <h3 className="mt-1 font-semibold">{t(`dash.onboarding.step.${step}.title`)}</h3>
                <p className="mt-1 text-sm text-muted">{t(`dash.onboarding.step.${step}.body`)}</p>
              </li>
            ))}
          </ol>
          <div className="mt-8 flex flex-wrap items-start gap-3">
            <Link href="/dashboard/projects/new" className="btn-primary px-5 py-2">
              <span aria-hidden="true">+</span>
              {t("dash.onboarding.create")}
            </Link>
            <ActionForm action={createSampleProjectAction} label={t("dash.onboarding.sample")}>
              <SubmitButton variant="secondary">{t("dash.onboarding.sample")}</SubmitButton>
            </ActionForm>
          </div>
          <p className="mt-3 max-w-[62ch] text-[13px] text-muted">{t("dash.onboarding.sampleHint")}</p>
        </section>
      ) : (
        <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section className="panel overflow-x-auto" aria-labelledby="projects-heading">
            <h2 id="projects-heading" className="sr-only">
              {t("dash.title")}
            </h2>
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="border-b border-line text-[13px] text-muted">
                <tr>
                  <th scope="col" className="px-5 py-3 font-medium">
                    {t("dash.table.project")}
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    {t("dash.table.progress")}
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    {t("dash.table.waiting")}
                  </th>
                  <th scope="col" className="px-5 py-3 font-medium">
                    {t("dash.table.portal")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {projects.map(({ project, client, progress, pending, steps, linkState }) => {
                  const archived = project.status === "archived";
                  const stepsLabel = t("dash.stepsDone", { done: progress.overall.done, total: progress.overall.total });
                  return (
                    <tr key={project.id} className={archived ? "text-muted" : undefined} data-testid="project-row">
                      <th scope="row" className="px-5 py-3.5 font-normal">
                        <Link href={`/dashboard/projects/${project.id}`} className="font-medium text-ink hover:underline">
                          {project.name}
                        </Link>
                        {project.isSample ? <span className="badge-neutral ml-2">{t("proj.sample.badge")}</span> : null}
                        <div className="text-[13px] text-muted">{client.name}</div>
                      </th>
                      <td className="w-48 px-3 py-3.5">
                        <ProgressTrack steps={steps} label={stepsLabel} />
                        <div className="mt-1.5 text-[13px] text-muted tabular-nums">
                          {progress.overall.percent}% <span aria-hidden="true">/</span> {stepsLabel}
                        </div>
                      </td>
                      <td className="px-3 py-3.5">
                        {pending.length > 0 ? (
                          <span className="badge-wait">{t("dash.waiting.count", { count: pending.length })}</span>
                        ) : (
                          <span className="text-muted">0</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        {archived ? (
                          <span className="badge-neutral">{t("dash.archived")}</span>
                        ) : (
                          <span className={linkState === "active" ? "badge-done" : "badge-danger"}>{t(`link.${linkState}`)}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          <section className="panel" aria-labelledby="waiting-heading">
            <div className="panel-header">
              <h2 id="waiting-heading" className="panel-title">
                {t("dash.waiting.title")}
              </h2>
              {waiting.length > 0 ? <span className="badge-wait">{t("dash.waiting.count", { count: waiting.length })}</span> : null}
            </div>
            {waiting.length === 0 ? (
              <p className="px-5 py-5 text-sm text-muted">{t("dash.waiting.empty")}</p>
            ) : (
              <ul className="divide-y divide-line text-sm" data-testid="waiting-list">
                {waiting.map((action) => (
                  <li key={`${action.kind}-${action.id}`} className="px-5 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0">{action.title}</span>
                      <span className="badge-neutral shrink-0">{t(`pending.${action.kind}`)}</span>
                    </div>
                    <Link href={`/dashboard/projects/${action.project.id}`} className="text-[13px] text-muted hover:underline">
                      {action.project.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  );
}
