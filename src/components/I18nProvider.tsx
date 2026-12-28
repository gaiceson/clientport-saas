"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useOptimistic, useRef, useTransition, type ReactNode } from "react";
import {
  isLocale,
  LOCALE_COOKIE,
  LOCALE_MAX_AGE_SECONDS,
  LOCALE_STORAGE_KEY,
  translatorFor,
  type Locale,
  type Messages,
  type Translator,
} from "@/lib/i18n/config";

type I18n = {
  /** The language on screen. Follows a new choice at once, before the server has answered. */
  locale: Locale;
  t: Translator;
  /** Saves the choice (cookie and localStorage) and re-renders the page in that language. */
  setLocale: (next: Locale) => void;
};

const I18nContext = createContext<I18n | null>(null);

function readCookie(): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

function writeCookie(locale: Locale): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${LOCALE_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
}

// Storage can be blocked (private mode, embedded views). The cookie alone is enough then.
function readStored(): string | null {
  try {
    return window.localStorage.getItem(LOCALE_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStored(locale: Locale): void {
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // see readStored
  }
}

/**
 * Gives client components the dictionary the server rendered the page with.
 * The cookie decides the language, because the server reads it; localStorage is
 * a second copy that puts the cookie back if it has gone missing.
 */
export function I18nProvider({ locale, messages, children }: { locale: Locale; messages: Messages; children: ReactNode }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(locale);

  const setLocale = useCallback(
    (next: Locale) => {
      writeCookie(next);
      writeStored(next);
      startTransition(() => {
        setShown(next);
        // Server components read the cookie, so the page is fetched again in the new language.
        router.refresh();
      });
    },
    [router, setShown],
  );

  // The cookie value a re-render was last asked for, so a server that keeps answering in another language cannot cause a loop.
  const askedFor = useRef<string | null>(null);

  // Runs on load, after every switch, and again whenever this page comes back into view:
  // a page left through a link stays mounted but hidden, in the language it was rendered in.
  useEffect(() => {
    const cookie = readCookie();
    const stored = readStored();
    if (!isLocale(cookie)) {
      // No cookie (never chosen, expired or cleared): bring back the saved choice, if there is one.
      if (isLocale(stored) && stored !== locale) setLocale(stored);
      else document.documentElement.lang = locale;
      return;
    }
    if (stored !== cookie) writeStored(cookie);
    if (cookie === locale) {
      askedFor.current = null;
      document.documentElement.lang = locale;
    } else if (askedFor.current !== cookie) {
      // The language was changed on another page while this one was hidden.
      askedFor.current = cookie;
      setLocale(cookie);
    }
  }, [locale, setLocale]);

  const value = useMemo<I18n>(() => ({ locale: shown, t: translatorFor(messages), setLocale }), [shown, messages, setLocale]);
  return <I18nContext value={value}>{children}</I18nContext>;
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n() needs an <I18nProvider> above it. Wrap the page in <LocaleScope>.");
  return value;
}
