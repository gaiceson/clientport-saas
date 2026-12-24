import { en, type MessageKey } from "./en";
import { ko } from "./ko";

export const LOCALES = ["en", "ko"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "cp_locale";

export const dictionaries: Record<Locale, Record<MessageKey, string>> = { en, ko };

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

export type Translator = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** `{name}` placeholders are replaced from `vars`; unknown placeholders are left as written. */
export function createTranslator(locale: Locale): Translator {
  const dictionary = dictionaries[locale];
  return (key, vars) => {
    const template = dictionary[key] ?? en[key] ?? key;
    if (!vars) return template;
    return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
  };
}

export type { MessageKey };
