import type { Metadata } from "next";
import { Suspense } from "react";
import { LegalLinks } from "@/components/SiteFooter";
import { PageHeader, PageLoading } from "@/components/ui";
import { getDb } from "@/db";
import { PLAN_TIERS, type PlanTier } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { checkoutUrl } from "@/lib/billing/checkout";
import { billingPortalUrl } from "@/lib/env";
import type { MessageKey } from "@/lib/i18n/dictionaries";
import { getI18n } from "@/lib/i18n/server";
import { paidTierFromParam, PLANS } from "@/lib/plans";
import { countActivePortals } from "@/lib/services/projects";

export const metadata: Metadata = { title: "Plan and billing" };

export default function BillingPage({ searchParams }: PageProps<"/dashboard/billing">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Billing searchParams={searchParams} />
    </Suspense>
  );
}

const FEATURES: Record<PlanTier, MessageKey[]> = {
  free: ["pricing.free.portals", "pricing.feature.templates", "pricing.feature.approvals", "pricing.feature.noBranding"],
  pro: ["pricing.pro.portals", "pricing.feature.templates", "pricing.feature.approvals", "pricing.feature.noBranding"],
  agency: ["pricing.agency.portals", "pricing.feature.templates", "pricing.feature.approvals", "pricing.feature.branding"],
};

async function Billing({ searchParams }: Pick<PageProps<"/dashboard/billing">, "searchParams">) {
  const { plan } = await searchParams;
  const { agency, user } = await requireUser();
  const { t } = await getI18n();
  const used = await countActivePortals(await getDb(), agency.id);
  const limit = PLANS[agency.planTier].portalLimit;
  const currentRank = PLAN_TIERS.indexOf(agency.planTier);
  const manageUrl = billingPortalUrl(agency.planTier);
  // The plan picked on the pricing page (`?plan=pro`), while it is still an upgrade from the current one.
  const requested = paidTierFromParam(Array.isArray(plan) ? plan[0] : plan);
  const selected = requested && PLAN_TIERS.indexOf(requested) > currentRank ? requested : null;
  const selectedUrl = selected ? checkoutUrl(selected, { id: agency.id, email: user.email }) : null;

  return (
    <>
      <PageHeader title={t("billing.title")} />
      {selected ? (
        <section className="panel mb-6 border-accent px-5 py-4" aria-label={t("billing.selected.badge")} data-testid="selected-plan-banner">
          <h2 className="text-lg font-semibold tracking-tight">{t("billing.selected.title", { plan: t(`pricing.${selected}.name`) })}</h2>
          <p className="mt-1 text-sm text-muted">{selectedUrl ? t("billing.selected.body") : t("billing.notConfigured")}</p>
          {selectedUrl ? (
            <p className="mt-3">
              <a href={selectedUrl} className="btn-primary px-5 py-2" data-testid="selected-plan-checkout">
                {t("billing.selected.cta")}
              </a>
            </p>
          ) : null}
        </section>
      ) : null}
      <section className="panel mb-6 px-5 py-4" aria-label={t("billing.current")}>
        <p className="text-[13px] text-muted">{t("billing.current")}</p>
        <p className="mt-1 text-xl font-semibold tracking-tight" data-testid="current-plan">
          {t(`pricing.${agency.planTier}.name`)}
        </p>
        <p className="mt-1 text-sm text-muted" data-testid="portal-usage">
          {limit === null ? t("billing.usage.unlimited", { used }) : t("billing.usage.limit", { used, limit })}
        </p>
        {agency.planTier === "free" ? null : manageUrl ? (
          <p className="mt-3">
            <a href={manageUrl} className="btn-secondary" rel="noreferrer" data-testid="manage-subscription">
              {t("billing.manage")}
            </a>
          </p>
        ) : (
          <p className="mt-3 text-[13px] text-muted" data-testid="manage-subscription-hint">
            {t("billing.manageUnavailable")}
          </p>
        )}
      </section>

      <div className="grid gap-4 md:grid-cols-3">
        {PLAN_TIERS.map((tier, rank) => {
          const isCurrent = tier === agency.planTier;
          const url = tier === "free" ? null : checkoutUrl(tier, { id: agency.id, email: user.email });
          return (
            <section
              key={tier}
              className={`panel flex flex-col p-6 ${isCurrent || tier === selected ? "border-accent" : ""}`}
              aria-label={t(`pricing.${tier}.name`)}
              data-testid={`plan-card-${tier}`}
              data-selected={tier === selected ? "true" : undefined}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold">{t(`pricing.${tier}.name`)}</h2>
                {isCurrent ? <span className="badge-done">{t("billing.currentBadge")}</span> : null}
                {tier === selected ? <span className="badge-wait">{t("billing.selected.badge")}</span> : null}
              </div>
              <p className="mt-3">
                <span className="text-3xl font-semibold tracking-tight tabular-nums">${PLANS[tier].priceMonthly}</span>
                <span className="ml-1.5 text-sm text-muted">{t("pricing.perMonth")}</span>
              </p>
              <ul className="mt-5 mb-6 space-y-2 text-sm">
                {FEATURES[tier].map((feature) => (
                  <li key={feature} className="border-t border-line pt-2">
                    {t(feature)}
                  </li>
                ))}
              </ul>
              {rank > currentRank ? (
                url ? (
                  <a href={url} className="btn-primary mt-auto">
                    {t("billing.upgrade", { plan: t(`pricing.${tier}.name`) })}
                  </a>
                ) : (
                  <p className="mt-auto text-[13px] text-muted">{t("billing.notConfigured")}</p>
                )
              ) : null}
            </section>
          );
        })}
      </div>
      <p className="mt-4 text-[13px] text-muted">{t("billing.manageHint")}</p>
      <LegalLinks t={t} className="mt-3 text-[13px] text-muted" />
    </>
  );
}
