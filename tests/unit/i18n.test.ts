import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createTranslator,
  DEFAULT_LOCALE,
  dictionaries,
  INTL_LOCALES,
  isLocale,
  LOCALE_COOKIE,
  LOCALE_NAMES,
  LOCALE_STORAGE_KEY,
  LOCALES,
  translatorFor,
  type MessageKey,
} from "@/lib/i18n/dictionaries";
import { PLANS } from "@/lib/plans";
import { TEMPLATES } from "@/lib/templates";
import { defaultCurrency, formatDate, formatMoney } from "@/lib/validation";

const LOCALES_DIR = path.resolve(__dirname, "../../locales");
const keys = Object.keys(dictionaries.en) as MessageKey[];
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

/** Text that is meant to read the same as the English: plan names everywhere, the example email address, and one loanword in Spanish. */
const SAME_AS_ENGLISH: Record<string, MessageKey[]> = {
  ko: ["pricing.free.name", "pricing.pro.name", "pricing.agency.name", "auth.placeholder.email"],
  ja: ["pricing.free.name", "pricing.pro.name", "pricing.agency.name", "auth.placeholder.email"],
  es: ["pricing.free.name", "pricing.pro.name", "pricing.agency.name", "portal.tab.onboarding"],
};

describe("languages", () => {
  it("offers English (the default), Korean, Japanese and Spanish", () => {
    expect([...LOCALES]).toEqual(["en", "ko", "ja", "es"]);
    expect(DEFAULT_LOCALE).toBe("en");
    expect(LOCALE_NAMES).toEqual({ en: "English", ko: "한국어", ja: "日本語", es: "Español" });
    expect(Object.keys(INTL_LOCALES).sort()).toEqual([...LOCALES].sort());
    expect(Object.keys(dictionaries).sort()).toEqual([...LOCALES].sort());
  });

  it("keeps the choice under the name `lang`, in a cookie and in localStorage", () => {
    expect(LOCALE_COOKIE).toBe("lang");
    expect(LOCALE_STORAGE_KEY).toBe("lang");
  });

  it("accepts only the four language codes", () => {
    for (const locale of LOCALES) expect(isLocale(locale)).toBe(true);
    for (const value of ["EN", "en-US", "fr", "", null, undefined, 1, "../ko"]) expect(isLocale(value), String(value)).toBe(false);
  });
});

describe("locales/*.json", () => {
  it("is one flat JSON file of strings per language, with no key written twice", () => {
    expect(readdirSync(LOCALES_DIR).sort()).toEqual(LOCALES.map((locale) => `${locale}.json`).sort());
    for (const locale of LOCALES) {
      const source = readFileSync(path.join(LOCALES_DIR, `${locale}.json`), "utf8");
      const parsed = JSON.parse(source) as Record<string, unknown>;
      for (const [key, value] of Object.entries(parsed)) expect(typeof value, `${locale}: ${key}`).toBe("string");
      // JSON.parse keeps the last of two equal keys without complaint, so count them in the source.
      const written = [...source.matchAll(/^\s*"((?:[^"\\]|\\.)+)":/gm)].map((match) => match[1]);
      expect(written.filter((key, index) => written.indexOf(key) !== index), `${locale}: duplicate keys`).toEqual([]);
      expect(written).toHaveLength(Object.keys(parsed).length);
    }
  });

  it.each(LOCALES)("%s has exactly the English key set: nothing missing, nothing extra", (locale) => {
    const own = Object.keys(dictionaries[locale]);
    expect(keys.filter((key) => !(key in dictionaries[locale])), `missing from ${locale}.json`).toEqual([]);
    expect(own.filter((key) => !(key in dictionaries.en)), `only in ${locale}.json`).toEqual([]);
    expect(own).toHaveLength(keys.length);
  });

  it.each(LOCALES)("%s has no empty text and no stray whitespace", (locale) => {
    for (const key of keys) {
      const value = dictionaries[locale][key];
      expect(value.trim(), `${locale}: ${key}`).not.toBe("");
      expect(value, `${locale}: ${key}`).toBe(value.trim());
    }
  });

  it.each(LOCALES)("%s uses the same {placeholders} as English in every text", (locale) => {
    for (const key of keys) expect(placeholders(dictionaries[locale][key]), `${locale}: ${key}`).toEqual(placeholders(dictionaries.en[key]));
  });

  it.each(["ko", "ja", "es"] as const)("%s is translated, not a copy of the English", (locale) => {
    const same = keys.filter((key) => dictionaries[locale][key] === dictionaries.en[key]);
    expect(same.sort()).toEqual([...SAME_AS_ENGLISH[locale]].sort());
  });

  it("writes Korean in Hangul and Japanese in kana or kanji", () => {
    const untranslated = (locale: "ko" | "ja", script: RegExp) =>
      keys.filter((key) => !script.test(dictionaries[locale][key]) && !SAME_AS_ENGLISH[locale].includes(key));
    expect(untranslated("ko", /[\uac00-\ud7a3]/)).toEqual([]);
    expect(untranslated("ja", /[\u3040-\u30ff\u4e00-\u9faf]/)).toEqual([]);
    // Japanese text must not have been pasted from the Korean file, or the other way round.
    expect(keys.filter((key) => /[\uac00-\ud7a3]/.test(dictionaries.ja[key]))).toEqual([]);
    expect(keys.filter((key) => /[\u3040-\u30ff]/.test(dictionaries.ko[key]))).toEqual([]);
  });

  it("keeps the plan names and leaves prices out of the translated text", () => {
    for (const locale of LOCALES) {
      const t = createTranslator(locale);
      expect([t("pricing.free.name"), t("pricing.pro.name"), t("pricing.agency.name")]).toEqual(["Free", "Pro", "Agency"]);
      // "$49" and "$99" are drawn from the plan table next to these labels, never typed into a dictionary.
      for (const key of keys.filter((candidate) => candidate.startsWith("pricing."))) expect(t(key), `${locale}: ${key}`).not.toMatch(/[$₩¥€]/);
    }
    expect([PLANS.free.priceMonthly, PLANS.pro.priceMonthly, PLANS.agency.priceMonthly]).toEqual([0, 49, 99]);
  });
});

describe("translator", () => {
  it("fills in variables in every language", () => {
    const vars = { done: 2, total: 5 };
    expect(createTranslator("en")("portal.progress", vars)).toBe("2 of 5 steps complete");
    expect(createTranslator("ko")("portal.progress", vars)).toBe("5단계 중 2단계 완료");
    expect(createTranslator("ja")("portal.progress", vars)).toBe("5 ステップ中 2 ステップ完了");
    expect(createTranslator("es")("portal.progress", vars)).toBe("2 de 5 pasos completados");
  });

  it("leaves an unknown placeholder as written and falls back to the key for unknown text", () => {
    const t = translatorFor(dictionaries.en);
    expect(t("portal.progress", { done: 1 })).toBe("1 of {total} steps complete");
    expect(t("no.such.key" as MessageKey)).toBe("no.such.key");
  });
});

describe("language-dependent formatting", () => {
  it("formats money the way each language writes it", () => {
    expect(formatMoney(125_050, "USD", "en")).toBe("$1,250.50");
    expect(formatMoney(500_000, "KRW", "ko")).toBe("₩500,000");
    expect(formatMoney(300_000, "JPY", "ja")).toMatch(/^[¥￥]300,000$/);
    expect(formatMoney(1_250_050, "EUR", "es").replace(/\s/g, " ")).toBe("12.500,50 €");
  });

  it("formats dates the way each language writes them", () => {
    const date = new Date(Date.UTC(2027, 0, 15));
    expect(formatDate(date, "en")).toBe("Jan 15, 2027");
    expect(formatDate(date, "ko")).toBe("2027. 1. 15.");
    expect(formatDate(date, "ja")).toBe("2027/01/15");
    expect(formatDate(date, "es")).toBe("15 ene 2027");
  });

  it("starts a new project in the currency that goes with the language", () => {
    expect(LOCALES.map(defaultCurrency)).toEqual(["USD", "KRW", "JPY", "USD"]);
  });
});

describe("project templates", () => {
  it.each(TEMPLATES)("$key has text in all four languages", (template) => {
    const texts = [
      template.name,
      template.summary,
      ...template.checklist.flatMap((item) => [item.title, item.description]),
      ...template.milestones.flatMap((milestone) => [milestone.title, milestone.description]),
      ...template.invoices.map((invoice) => invoice.label),
    ];
    for (const text of texts) {
      expect(Object.keys(text).sort(), text.en).toEqual([...LOCALES].sort());
      for (const locale of LOCALES) expect(text[locale].trim(), `${locale}: ${text.en}`).not.toBe("");
      expect(text.ko, text.en).toMatch(/[\uac00-\ud7a3]/);
      expect(text.ja, text.en).toMatch(/[\u3040-\u30ff\u4e00-\u9faf]/);
    }
  });
});
