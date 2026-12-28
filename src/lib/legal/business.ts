import type { Locale } from "@/lib/i18n/dictionaries";

/**
 * The business that operates this deployment. Shown in the site footer and on
 * the legal pages, as merchant-of-record review and Korean e-commerce
 * disclosure rules expect. If you run your own copy of ClientPort, replace
 * these details (and review src/lib/legal/content.ts) before going live.
 */
export const BUSINESS = {
  name: { en: "HAEIN LINK", ko: "해인링크" },
  representative: { en: "Donghyun Son", ko: "손동현" },
  registrationNumber: "253-46-00451",
  address: {
    en: "14F, 1404-ho, 280 Gamasan-ro, Guro-gu, Seoul, 08302, South Korea",
    ko: "서울특별시 구로구 가마산로 280, 14층 1404호",
  },
  email: "gaiceson@gmail.com",
} as const;

/** The payment provider that sells subscriptions as Merchant of Record. */
export const PAYMENT_PROVIDER = "Creem";

export const LEGAL_PAGES = ["terms", "privacy", "refund"] as const;
export type LegalSlug = (typeof LEGAL_PAGES)[number];

/**
 * The legal documents and the business details exist in English, the original,
 * and Korean. Every other interface language reads the English original.
 */
export type LegalLocale = "en" | "ko";

export function legalLocale(locale: Locale): LegalLocale {
  return locale === "ko" ? "ko" : "en";
}

export function businessDetails(locale: Locale) {
  const language = legalLocale(locale);
  return {
    name: language === "ko" ? `${BUSINESS.name.ko} (${BUSINESS.name.en})` : `${BUSINESS.name.en} (${BUSINESS.name.ko})`,
    representative: BUSINESS.representative[language],
    registrationNumber: BUSINESS.registrationNumber,
    address: BUSINESS.address[language],
    email: BUSINESS.email,
  };
}
