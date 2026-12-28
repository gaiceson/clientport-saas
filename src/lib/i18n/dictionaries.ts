import en from "../../../locales/en.json";
import es from "../../../locales/es.json";
import ja from "../../../locales/ja.json";
import ko from "../../../locales/ko.json";
import { translatorFor, type Locale, type Messages, type Translator } from "./config";

export * from "./config";

/** One flat `key: text` file per language in `locales/`. The four files hold the same keys. */
export const dictionaries: Record<Locale, Messages> = { en, ko, ja, es };

export function createTranslator(locale: Locale): Translator {
  return translatorFor(dictionaries[locale]);
}
