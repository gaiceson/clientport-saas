import { INTL_LOCALES, type Locale } from "@/lib/i18n/config";

/** Returns the URL if it is an absolute http(s) URL, otherwise null. Blocks `javascript:` and friends. */
export function safeHttpUrl(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function isHexColor(value: string | null | undefined): value is string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
}

/** Black or white, whichever reads better on the given background (WCAG relative luminance). */
export function readableTextOn(hex: string): "#ffffff" | "#111111" {
  if (!isHexColor(hex)) return "#ffffff";
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  const contrastWithWhite = 1.05 / (luminance + 0.05);
  const contrastWithDark = (luminance + 0.05) / (0.0056 + 0.05); // #111111 has luminance 0.0056
  return contrastWithDark > contrastWithWhite ? "#111111" : "#ffffff";
}

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

/** Trimmed string from a form field, capped so a hostile client cannot store megabytes of text. */
export function field(formData: FormData, name: string, maxLength = 2000): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

const ZERO_DECIMAL_CURRENCIES = new Set(["KRW", "JPY", "VND"]);
export const CURRENCIES = ["USD", "EUR", "KRW", "JPY", "GBP"] as const;

export function isCurrency(value: string): boolean {
  return (CURRENCIES as readonly string[]).includes(value);
}

/** "1,250.50" in USD becomes 125050; "500000" in KRW stays 500000. Null when not a valid amount. */
export function parseAmountToMinor(input: string, currency: string): number | null {
  const cleaned = input.replace(/[,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const amount = Number(cleaned);
  if (!Number.isFinite(amount) || amount > 1_000_000_000) return null;
  return ZERO_DECIMAL_CURRENCIES.has(currency) ? Math.round(amount) : Math.round(amount * 100);
}

/** The currency a new project or invoice starts with for someone working in this language. */
export function defaultCurrency(locale: Locale): (typeof CURRENCIES)[number] {
  if (locale === "ko") return "KRW";
  if (locale === "ja") return "JPY";
  return "USD";
}

export function formatMoney(amountMinor: number, currency: string, locale: Locale): string {
  const major = ZERO_DECIMAL_CURRENCIES.has(currency) ? amountMinor : amountMinor / 100;
  return new Intl.NumberFormat(INTL_LOCALES[locale], { style: "currency", currency }).format(major);
}

export function formatDate(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(INTL_LOCALES[locale], { dateStyle: "medium", timeZone: "UTC" }).format(
    date,
  );
}

/** Minor units back to what a person types into an amount field: 125050 USD becomes "1250.50". */
export function amountInputValue(amountMinor: number, currency: string): string {
  return ZERO_DECIMAL_CURRENCIES.has(currency) ? String(amountMinor) : (amountMinor / 100).toFixed(2);
}

/** A Date as the YYYY-MM-DD an <input type="date"> expects. */
export function dateInputValue(date: Date | null): string {
  return date ? date.toISOString().slice(0, 10) : "";
}
