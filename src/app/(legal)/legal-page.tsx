import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { LocaleScope, LocaleToggle, Wordmark } from "@/components/ui";
import { safeHttpUrl } from "@/lib/validation";
import { getI18n } from "@/lib/i18n/server";
import { businessDetails, type LegalSlug } from "@/lib/legal/business";
import { legalDocument } from "@/lib/legal/content";

/** One of the public legal documents, in the visitor's language. No login is involved. */
export async function LegalPage({ slug }: { slug: LegalSlug }) {
  const { locale, t } = await getI18n();
  const document = legalDocument(slug, locale, { billingPortalUrl: safeHttpUrl(process.env.BILLING_PORTAL_URL) });
  const business = businessDetails(locale);

  return (
    <LocaleScope locale={locale} className="flex flex-1 flex-col bg-surface">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <Link href="/" aria-label="ClientPort">
            <Wordmark className="text-lg" />
          </Link>
          <LocaleToggle locale={locale} label={t("common.language")} />
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
        <h1 className="text-3xl font-semibold tracking-tight">{document.title}</h1>
        <p className="mt-2 text-[13px] text-muted">{t("legal.updated", { date: document.updated })}</p>
        <p className="mt-6 leading-relaxed">{document.intro}</p>

        {document.sections.map((section) => (
          <section key={section.heading} className="mt-10">
            <h2 className="text-lg font-semibold">{section.heading}</h2>
            {section.body.map((block, index) =>
              typeof block === "string" ? (
                <p key={index} className="mt-3 leading-relaxed">
                  {block}
                </p>
              ) : (
                <ul key={index} className="mt-3 list-disc space-y-2 pl-5 leading-relaxed">
                  {block.list.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              ),
            )}
          </section>
        ))}

        <section className="panel mt-12 px-5 py-4" aria-label={t("legal.business.title")}>
          <h2 className="font-semibold">{t("legal.business.title")}</h2>
          <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-muted">{t("legal.business.name")}</dt>
            <dd>{business.name}</dd>
            <dt className="text-muted">{t("legal.business.representative")}</dt>
            <dd>{business.representative}</dd>
            <dt className="text-muted">{t("legal.business.registration")}</dt>
            <dd className="tabular-nums">{business.registrationNumber}</dd>
            <dt className="text-muted">{t("legal.business.address")}</dt>
            <dd>{business.address}</dd>
            <dt className="text-muted">{t("legal.business.email")}</dt>
            <dd>
              <a href={`mailto:${business.email}`} className="link">
                {business.email}
              </a>
            </dd>
          </dl>
        </section>
      </main>

      <SiteFooter locale={locale} t={t} />
    </LocaleScope>
  );
}
