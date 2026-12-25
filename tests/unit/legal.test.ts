import { describe, expect, it } from "vitest";
import { dictionaries, LOCALES } from "@/lib/i18n/dictionaries";
import { BUSINESS, businessDetails, LEGAL_PAGES } from "@/lib/legal/business";
import { legalDocument, type LegalDocument } from "@/lib/legal/content";
import { PLANS } from "@/lib/plans";

const textOf = (document: LegalDocument) =>
  [
    document.title,
    document.intro,
    ...document.sections.flatMap((section) => [section.heading, ...section.body.flatMap((block) => (typeof block === "string" ? [block] : block.list))]),
  ].join("\n");

describe("legal documents", () => {
  it("exist for every page in both languages, with the same structure", () => {
    for (const slug of LEGAL_PAGES) {
      const en = legalDocument(slug, "en");
      const ko = legalDocument(slug, "ko");
      expect(en.title).not.toBe(ko.title);
      expect(en.sections.length).toBeGreaterThanOrEqual(6);
      // A section added to one language and forgotten in the other shows up here.
      expect(ko.sections.map((section) => section.body.length)).toEqual(en.sections.map((section) => section.body.length));
      for (const locale of LOCALES) {
        const document = legalDocument(slug, locale);
        expect(document.updated).toMatch(/2026/);
        expect(textOf(document)).toContain(BUSINESS.email);
        expect(textOf(document)).toContain(BUSINESS.name[locale]);
        expect(textOf(document)).not.toMatch(/undefined|null|\[object/);
        expect(dictionaries[locale][`legal.${slug}`]).toBe(document.title);
      }
    }
  });

  it("quote the prices from the plan table, so they cannot drift apart", () => {
    for (const locale of LOCALES) {
      for (const slug of ["terms", "refund"] as const) {
        const text = textOf(legalDocument(slug, locale));
        expect(text).toContain(`US$${PLANS.pro.priceMonthly}`);
        expect(text).toContain(`US$${PLANS.agency.priceMonthly}`);
      }
    }
  });

  it("refund policy states the subscription nature, billing cycle, cancellation and the 7-day refund window", () => {
    const en = textOf(legalDocument("refund", "en"));
    expect(en).toMatch(/software delivered online as a subscription/);
    expect(en).toMatch(/billed monthly, in advance/);
    expect(en).toMatch(/cancel at any time/);
    expect(en).toMatch(/not charged on your next billing date/);
    expect(en).toMatch(/charged twice/);
    expect(en).toMatch(/technical reasons on our side/);
    expect(en).toContain(`Email ${BUSINESS.email} within 7 days of the charge`);

    const ko = textOf(legalDocument("refund", "ko"));
    expect(ko).toMatch(/구독형 소프트웨어/);
    expect(ko).toMatch(/매월 선불로 청구/);
    expect(ko).toMatch(/언제든지 해지 수수료 없이 해지/);
    expect(ko).toMatch(/다음 결제일부터 요금이 청구되지 않습니다/);
    expect(ko).toMatch(/오과금/);
    expect(ko).toMatch(/기술적 사유/);
    expect(ko).toContain("결제일로부터 7일 이내");
  });

  it("refund policy links the customer portal when one is configured, and says where to find it otherwise", () => {
    const portal = "https://creem.io/my-orders/login";
    for (const locale of LOCALES) {
      expect(textOf(legalDocument("refund", locale, { billingPortalUrl: portal }))).toContain(portal);
      expect(textOf(legalDocument("refund", locale))).not.toContain("https://");
    }
    expect(textOf(legalDocument("refund", "en"))).toMatch(/Manage or cancel subscription/);
    expect(textOf(legalDocument("refund", "ko"))).toContain(dictionaries.ko["billing.manage"]);
  });

  it("privacy policy names who is responsible and each processor", () => {
    const en = textOf(legalDocument("privacy", "en"));
    const ko = textOf(legalDocument("privacy", "ko"));
    for (const name of ["Creem", "Hostinger", "Cloudflare", "cp_session", "cp_locale"]) {
      expect(en).toContain(name);
      expect(ko).toContain(name);
    }
    expect(en).toContain(BUSINESS.representative.en);
    expect(ko).toContain(`개인정보 보호책임자는 ${BUSINESS.representative.ko}`);
  });
});

describe("business information", () => {
  it("carries the registered details in both languages", () => {
    expect(businessDetails("ko")).toEqual({
      name: "해인링크 (HAEIN LINK)",
      representative: "손동현",
      registrationNumber: "253-46-00451",
      address: "서울특별시 구로구 가마산로 280, 14층 1404호",
      email: "gaiceson@gmail.com",
    });
    expect(businessDetails("en")).toEqual({
      name: "HAEIN LINK (해인링크)",
      representative: "Donghyun Son",
      registrationNumber: "253-46-00451",
      address: "14F, 1404-ho, 280 Gamasan-ro, Guro-gu, Seoul, 08302, South Korea",
      email: "gaiceson@gmail.com",
    });
  });
});
