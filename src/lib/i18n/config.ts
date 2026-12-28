/**
 * Language settings with no dictionary attached, so client components can
 * import them without pulling all four dictionaries into the browser bundle.
 */
export const LOCALES = ["en", "ko", "ja", "es"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";

/**
 * The visitor's language is kept in a cookie, so the server renders the right
 * language from the first byte, and mirrored in localStorage under the same
 * name, so the choice survives the cookie being cleared. URLs carry no language.
 */
export const LOCALE_COOKIE = "lang";
export const LOCALE_STORAGE_KEY = "lang";
export const LOCALE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

/** Each language under its own name, as the language menu lists them. */
export const LOCALE_NAMES: Record<Locale, string> = { en: "English", ko: "한국어", ja: "日本語", es: "Español" };

/** Locale tags for `Intl` date and number formatting. */
export const INTL_LOCALES: Record<Locale, string> = { en: "en-US", ko: "ko-KR", ja: "ja-JP", es: "es-ES" };

export type MessageKey = keyof typeof import("../../../locales/en.json");
export type Messages = Record<MessageKey, string>;

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

export type Translator = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** `{name}` placeholders are replaced from `vars`; unknown placeholders are left as written. */
export function translatorFor(messages: Messages): Translator {
  return (key, vars) => {
    const template = messages[key] ?? key;
    if (!vars) return template;
    return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
  };
}
