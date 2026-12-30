import Link from "next/link";
import { Suspense } from "react";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { SiteFooter } from "@/components/SiteFooter";
import { PortalPreview } from "@/components/PortalPreview";
import { LocaleScope, PageLoading, Wordmark } from "@/components/ui";
import type { MessageKey } from "@/lib/i18n/dictionaries";
import { getI18n } from "@/lib/i18n/server";
import { checkoutProviderLabel } from "@/lib/billing/checkout";
import { PLANS } from "@/lib/plans";

export default function HomePage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Landing />
    </Suspense>
  );
}

async function Landing() {
  const { locale, t } = await getI18n();

  const steps = ["1", "2", "3"] as const;
  const plans = [
    { tier: "free", features: ["pricing.free.portals", "pricing.feature.templates", "pricing.feature.approvals", "pricing.feature.noBranding"] },
    { tier: "pro", features: ["pricing.pro.portals", "pricing.feature.templates", "pricing.feature.approvals", "pricing.feature.noBranding"] },
    { tier: "agency", features: ["pricing.agency.portals", "pricing.feature.templates", "pricing.feature.approvals", "pricing.feature.branding"] },
  ] as const satisfies readonly { tier: keyof typeof PLANS; features: readonly MessageKey[] }[];

  return (
    <LocaleScope locale={locale} className="flex flex-1 flex-col bg-surface">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:gap-4 sm:px-6">
          <Wordmark className="text-lg" />
          <nav className="flex items-center gap-2 sm:gap-3">
            <LanguageSwitcher />
            {/* On phones the hero's own "Log in" button, right below, does this job. */}
            <Link href="/login" className="btn-quiet hidden sm:inline-flex">
              {t("nav.login")}
            </Link>
            <Link href="/signup" className="btn-primary">
              {t("nav.signup")}
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-16 lg:grid-cols-[1.1fr_1fr] lg:py-24">
          <div>
            <p className="badge-done px-2.5 py-1 text-[13px] whitespace-normal" data-testid="hero-badge">
              {t("landing.badge")}
            </p>
            <h1
              className="mt-4 max-w-[24ch] text-[1.875rem] leading-[1.25] font-semibold tracking-tight text-balance sm:text-4xl sm:leading-[1.15] lg:text-[2.75rem]"
              data-testid="hero-title"
            >
              {/* A " · " between items stays at the end of its line instead of opening the next one. */}
              {t("landing.title").replaceAll(" · ", "\u00a0· ")}
            </h1>
            <p className="mt-5 max-w-[52ch] text-base text-muted sm:text-lg" data-testid="hero-subtitle">
              {t("landing.subtitle")}
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/signup" className="btn-primary px-5 py-2.5 text-[15px]">
                {t("landing.cta")}
              </Link>
              <Link href="/login" className="btn-secondary px-5 py-2.5 text-[15px]">
                {t("landing.secondaryCta")}
              </Link>
            </div>
          </div>

          <PortalPreview locale={locale} t={t} caption={t("landing.preview.caption")} />
        </section>

        <section className="border-t border-line bg-page">
          <div className="mx-auto max-w-6xl px-6 py-16">
            <h2 className="text-2xl font-semibold tracking-tight">{t("landing.how.title")}</h2>
            <ol className="mt-8 grid gap-8 md:grid-cols-3">
              {steps.map((step) => (
                <li key={step} className="border-t-2 border-ink pt-4">
                  <span className="text-sm font-semibold text-muted tabular-nums">{step}</span>
                  <h3 className="mt-1 text-lg font-semibold">{t(`landing.how.${step}.title`)}</h3>
                  <p className="mt-2 text-muted">{t(`landing.how.${step}.body`)}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto max-w-6xl px-6 py-16">
            <h2 className="text-2xl font-semibold tracking-tight">{t("pricing.title")}</h2>
            <div className="mt-8 grid gap-4 md:grid-cols-3">
              {plans.map(({ tier, features }) => (
                <div key={tier} className="panel flex flex-col p-6">
                  <h3 className="font-semibold">{t(`pricing.${tier}.name`)}</h3>
                  <p className="mt-3">
                    <span className="text-3xl font-semibold tracking-tight tabular-nums">${PLANS[tier].priceMonthly}</span>
                    <span className="ml-1.5 text-sm text-muted">{t("pricing.perMonth")}</span>
                  </p>
                  <ul className="mt-5 flex-1 space-y-2 text-sm">
                    {features.map((feature) => (
                      <li key={feature} className="border-t border-line pt-2">
                        {t(feature)}
                      </li>
                    ))}
                  </ul>
                  <Link
                    href={tier === "free" ? "/signup" : `/signup?plan=${tier}`}
                    className={`${tier === "pro" ? "btn-primary" : "btn-secondary"} mt-6 py-2`}
                    data-testid={`pricing-cta-${tier}`}
                  >
                    {t("pricing.start", { plan: t(`pricing.${tier}.name`) })}
                  </Link>
                </div>
              ))}
            </div>
            <p className="mt-5 text-sm text-muted" data-testid="pricing-payment">
              {t("pricing.payment", { provider: checkoutProviderLabel() })}
            </p>
          </div>
        </section>
      </main>

      <SiteFooter locale={locale} t={t} />
    </LocaleScope>
  );
}
