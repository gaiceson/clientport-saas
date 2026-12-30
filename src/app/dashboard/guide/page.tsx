import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ContactButton } from "@/components/ContactButton";
import { PortalPreview } from "@/components/PortalPreview";
import { PageHeader, PageLoading } from "@/components/ui";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth/session";
import type { MessageKey } from "@/lib/i18n/dictionaries";
import { getI18n } from "@/lib/i18n/server";
import { PLANS } from "@/lib/plans";
import { listProjectOverviews } from "@/lib/services/projects";
import { MAX_PROJECT_UPLOAD_BYTES, MAX_PROJECT_UPLOADS, MAX_UPLOAD_BYTES, MAX_UPLOADS_PER_ITEM } from "@/lib/storage";

export const metadata: Metadata = { title: "User guide" };

const MB = 1024 * 1024;

export default function GuidePage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Guide />
    </Suspense>
  );
}

async function Guide() {
  const { agency } = await requireUser();
  const { locale, t } = await getI18n();
  const db = await getDb();
  const projects = await listProjectOverviews(db, agency.id);

  // Steps 3 and 4 happen on a project page: the newest project that is still open, if there is one.
  const current = projects.filter((entry) => entry.project.status === "active").at(-1)?.project.id;
  const onProject = (section: string) => (current ? `/dashboard/projects/${current}#${section}` : "/dashboard/projects/new");

  const terms = ["portal", "milestone", "feedback"] as const;
  const steps = [
    { step: "1", href: "/dashboard/settings", needsProject: false },
    { step: "2", href: "/dashboard/projects/new", needsProject: false },
    { step: "3", href: onProject("milestones-heading"), needsProject: true },
    { step: "4", href: onProject("portal-heading"), needsProject: true },
  ] as const;
  const points = ["1", "2", "3"] as const;

  const faq: { id: string; question: MessageKey; answer: string; link?: { href: string; label: string } }[] = [
    { id: "access", question: "guide.faq.access.q", answer: t("guide.faq.access.a") },
    {
      id: "upload",
      question: "guide.faq.upload.q",
      answer: t("guide.faq.upload.a", {
        fileMb: MAX_UPLOAD_BYTES / MB,
        perItem: MAX_UPLOADS_PER_ITEM,
        perProject: MAX_PROJECT_UPLOADS,
        projectMb: MAX_PROJECT_UPLOAD_BYTES / MB,
      }),
    },
    { id: "team", question: "guide.faq.team.q", answer: t("guide.faq.team.a") },
    {
      id: "plans",
      question: "guide.faq.plans.q",
      answer: t("guide.faq.plans.a", { free: PLANS.free.portalLimit ?? 0, pro: PLANS.pro.portalLimit ?? 0 }),
      link: { href: "/dashboard/billing", label: t("nav.billing") },
    },
    { id: "data", question: "guide.faq.data.q", answer: t("guide.faq.data.a"), link: { href: "/privacy", label: t("legal.privacy") } },
  ];

  return (
    <>
      <PageHeader title={t("nav.guide")} />
      <p className="-mt-3 mb-8 max-w-2xl text-muted" data-testid="guide-intro">
        {t("guide.intro")}
      </p>

      <div className="grid grid-cols-1 gap-8">
        <section aria-labelledby="guide-terms" data-testid="guide-terms">
          <h2 id="guide-terms" className="text-lg font-semibold">
            {t("guide.terms.title")}
          </h2>
          <dl className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
            {terms.map((term) => (
              <div key={term} className="panel px-5 py-4" data-testid="guide-term">
                <dt className="font-semibold text-accent-strong">{t(`guide.terms.${term}.name`)}</dt>
                <dd className="mt-1.5 text-sm text-muted">{t(`guide.terms.${term}.body`)}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="guide-steps" data-testid="guide-steps">
          <h2 id="guide-steps" className="text-lg font-semibold">
            {t("guide.steps.title")}
          </h2>
          <ol className="panel mt-3 divide-y divide-line">
            {steps.map(({ step, href, needsProject }) => (
              <li key={step} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4" data-testid="guide-step">
                <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent-strong tabular-nums">
                  {step}
                </span>
                <div className="min-w-0 flex-1 basis-64">
                  <h3 className="font-semibold">{t(`guide.steps.${step}.title`)}</h3>
                  <p className="mt-1 text-sm text-muted">{t(`guide.steps.${step}.body`)}</p>
                  {needsProject && !current && <p className="mt-1 text-[13px] text-wait">{t("guide.steps.needProject")}</p>}
                </div>
                <Link href={href} className="btn-secondary" aria-label={`${t(`guide.steps.${step}.title`)}: ${t("guide.steps.go")}`} data-testid={`guide-step-go-${step}`}>
                  {t("guide.steps.go")}
                </Link>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="guide-preview" className="panel grid grid-cols-1 items-center gap-6 px-5 py-5 md:grid-cols-2 md:gap-8 md:px-6" data-testid="guide-preview">
          <div className="min-w-0">
            <h2 id="guide-preview" className="text-lg font-semibold">
              {t("guide.preview.title")}
            </h2>
            <p className="mt-2 text-muted">{t("guide.preview.body")}</p>
            <ul className="mt-4 space-y-2 text-sm">
              {points.map((point) => (
                <li key={point} className="flex gap-2">
                  <span aria-hidden="true" className="font-semibold text-accent">
                    ✓
                  </span>
                  <span className="min-w-0">{t(`guide.preview.point.${point}`)}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="min-w-0">
            <PortalPreview locale={locale} t={t} caption={t("guide.preview.caption")} />
          </div>
        </section>

        <section aria-labelledby="guide-faq" data-testid="guide-faq">
          <h2 id="guide-faq" className="text-lg font-semibold">
            {t("guide.faq.title")}
          </h2>
          <div className="panel mt-3 divide-y divide-line">
            {faq.map(({ id, question, answer, link }) => (
              <details key={id} className="group px-5 py-3.5" data-testid={`guide-faq-${id}`}>
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-medium [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0">{t(question)}</span>
                  <span aria-hidden="true" className="shrink-0 text-muted transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="mt-2 max-w-3xl text-sm text-muted">
                  {answer}
                  {link && (
                    <>
                      {" "}
                      <Link href={link.href} className="link">
                        {link.label}
                      </Link>
                    </>
                  )}
                </p>
              </details>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent bg-accent-soft px-5 py-4" data-testid="guide-contact">
            <div className="min-w-0">
              <h3 className="font-semibold text-accent-strong">{t("guide.contact.title")}</h3>
              <p className="mt-0.5 text-sm">{t("guide.contact.body")}</p>
            </div>
            <ContactButton className="btn-primary" />
          </div>
        </section>
      </div>
    </>
  );
}
