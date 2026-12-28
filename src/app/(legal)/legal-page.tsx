import Link from "next/link";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { SiteFooter } from "@/components/SiteFooter";
import { LocaleScope, Wordmark } from "@/components/ui";
import { createTranslator } from "@/lib/i18n/dictionaries";
import { safeHttpUrl } from "@/lib/validation";
import { getI18n } from "@/lib/i18n/server";
import { businessDetails, legalLocale, type LegalSlug } from "@/lib/legal/business";
import { legalDocument } from "@/lib/legal/content";

/**
 * One of the public legal documents. No login is involved. The text is the English
 * original (Korean for Korean readers); only the header and footer follow the other languages.
 */
export async function LegalPage({ slug }: { slug: LegalSlug }) {
  const { locale, t } = await getI18n();
  const documentLocale = legalLocale(locale);
  const d = createTranslator(documentLocale);
  const document = legalDocument(slug, documentLocale, { billingPortalUrl: safeHttpUrl(process.env.BILLING_PORTAL_URL) });
  const business = businessDetails(documentLocale);

  return (
    <LocaleScope locale={locale} className="flex flex-1 flex-col bg-surface">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <Link href="/" aria-label="ClientPort">
            <Wordmark className="text-lg" />
          </Link>
          <LanguageSwitcher />
        </div>
      </header>

      <main lang={documentLocale} className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
        {documentLocale === locale ? null : (
          <p lang={locale} className="mb-6 rounded-md bg-page px-3 py-2 text-sm text-muted" data-testid="legal-english-only">
            {t("legal.englishOnly")}
          </p>
        )}
        <h1 className="text-3xl font-semibold tracking-tight">{document.title}</h1>
        <p className="mt-2 text-[13px] text-muted">{d("legal.updated", { date: document.updated })}</p>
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

        <section className="panel mt-12 px-5 py-4" aria-label={d("legal.business.title")}>
          <h2 className="font-semibold">{d("legal.business.title")}</h2>
          <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-muted">{d("legal.business.name")}</dt>
            <dd>{business.name}</dd>
            <dt className="text-muted">{d("legal.business.representative")}</dt>
            <dd>{business.representative}</dd>
            <dt className="text-muted">{d("legal.business.registration")}</dt>
            <dd className="tabular-nums">{business.registrationNumber}</dd>
            <dt className="text-muted">{d("legal.business.address")}</dt>
            <dd>{business.address}</dd>
            <dt className="text-muted">{d("legal.business.email")}</dt>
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
