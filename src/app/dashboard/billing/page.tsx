import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader, PageLoading } from "@/components/ui";
import { getDb } from "@/db";
import { PLAN_TIERS, type PlanTier } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { billingPortalUrl } from "@/lib/env";
import type { MessageKey } from "@/lib/i18n/dictionaries";
import { getI18n } from "@/lib/i18n/server";
import { PLANS } from "@/lib/plans";
import { countActivePortals } from "@/lib/services/projects";

export const metadata: Metadata = { title: "Plan and billing" };

export default function BillingPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Billing />
    </Suspense>
  );
}

/**
 * Hosted checkout page for a plan, with the agency id attached so the webhook
 * can tell who paid. `client_reference_id` is what Stripe Payment Links read;
 * for Polar or Creem, create the checkout with `metadata.agency_id` instead.
 */
function checkoutUrl(tier: PlanTier, agencyId: string, email: string): string | null {
  const base = tier === "pro" ? process.env.CHECKOUT_URL_PRO : tier === "agency" ? process.env.CHECKOUT_URL_AGENCY : undefined;
  if (!base) return null;
  try {
    const url = new URL(base);
    url.searchParams.set("client_reference_id", agencyId);
    url.searchParams.set("prefilled_email", email);
    return url.toString();
  } catch {
    return null;
  }
}

const FEATURES: Record<PlanTier, MessageKey[]> = {
  free: ["pricing.free.portals", "pricing.feature.templates", "pricing.feature.approvals", "pricing.feature.noBranding"],
  pro: ["pricing.pro.portals", "pricing.feature.templates", "pricing.feature.approvals", "pricing.feature.noBranding"],
  agency: ["pricing.agency.portals", "pricing.feature.templates", "pricing.feature.approvals", "pricing.feature.branding"],
};

async function Billing() {
  const { agency, user } = await requireUser();
  const { t } = await getI18n();
  const used = await countActivePortals(await getDb(), agency.id);
  const limit = PLANS[agency.planTier].portalLimit;
  const currentRank = PLAN_TIERS.indexOf(agency.planTier);
  const manageUrl = billingPortalUrl(agency.planTier);

  return (
    <>
      <PageHeader title={t("billing.title")} />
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
          const url = checkoutUrl(tier, agency.id, user.email);
          return (
            <section key={tier} className={`panel flex flex-col p-6 ${isCurrent ? "border-accent" : ""}`} aria-label={t(`pricing.${tier}.name`)}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold">{t(`pricing.${tier}.name`)}</h2>
                {isCurrent ? <span className="badge-done">{t("billing.currentBadge")}</span> : null}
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
    </>
  );
}
