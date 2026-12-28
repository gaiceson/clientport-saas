import type { OAuthProvider } from "@/db/schema";
import { oauthProvidersFor } from "@/lib/auth/oauth";
import type { Locale } from "@/lib/i18n/config";
import type { Translator } from "@/lib/i18n/dictionaries";
import type { PaidTier } from "@/lib/plans";

const ICONS: Record<OAuthProvider, React.ReactNode> = {
  google: (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.2045c0-.6381-.0573-1.2518-.1636-1.8409H9v3.4814h4.8436c-.2086 1.125-.8427 2.0782-1.7959 2.7164v2.2581h2.9087c1.7018-1.5668 2.6836-3.874 2.6836-6.615z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.4673-.8059 5.9564-2.1805l-2.9087-2.2581c-.8059.54-1.8368.8591-3.0477.8591-2.3441 0-4.3282-1.5832-5.036-3.7105H.9574v2.3318C2.4382 15.9832 5.4818 18 9 18z" />
      <path fill="#FBBC05" d="M3.964 10.71c-.18-.54-.2823-1.1168-.2823-1.71s.1023-1.17.2823-1.71V4.9582H.9574C.3477 6.1732 0 7.5477 0 9s.3477 2.8268.9574 4.0418L3.964 10.71z" />
      <path fill="#EA4335" d="M9 3.5795c1.3214 0 2.5077.4541 3.4405 1.346l2.5813-2.5814C13.4632.8918 11.426 0 9 0 5.4818 0 2.4382 2.0168.9574 4.9582L3.964 7.29C4.6718 5.1627 6.6559 3.5795 9 3.5795z" />
    </svg>
  ),
  microsoft: (
    <svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true">
      <path fill="#F25022" d="M1 1h9v9H1z" />
      <path fill="#7FBA00" d="M11 1h9v9h-9z" />
      <path fill="#00A4EF" d="M1 11h9v9H1z" />
      <path fill="#FFB900" d="M11 11h9v9h-9z" />
    </svg>
  ),
  github: (
    <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true">
      <path
        fill="#FFFFFF"
        d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"
      />
    </svg>
  ),
  kakao: (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path
        fill="#000000"
        d="M9 1.5C4.58 1.5 1 4.31 1 7.78c0 2.24 1.5 4.2 3.75 5.31l-.95 3.48c-.08.31.27.55.54.38l4.16-2.74c.17.01.33.02.5.02 4.42 0 8-2.81 8-6.28S13.42 1.5 9 1.5z"
      />
    </svg>
  ),
};

/**
 * Google, Microsoft, GitHub and Kakao buttons for the top of the login and
 * signup forms, followed by an "or with email" rule. Only configured providers
 * appear, Kakao first for Korean readers; with none, this renders nothing and
 * the form looks as it did before social login existed.
 *
 * Plain links, not <Link>: each one leaves the app for the provider.
 */
export function SocialButtons({ t, locale, plan }: { t: Translator; locale: Locale; plan: PaidTier | null }) {
  const providers = oauthProvidersFor(locale);
  if (providers.length === 0) return null;
  const query = plan ? `?plan=${plan}` : "";
  return (
    <div data-testid="social-login">
      <div className="space-y-2.5">
        {providers.map((provider) => (
          <a key={provider} href={`/api/auth/oauth/${provider}${query}`} className={`btn-social btn-social-${provider}`} data-testid={`oauth-${provider}`}>
            {ICONS[provider]}
            <span>{t(`auth.oauth.${provider}`)}</span>
          </a>
        ))}
      </div>
      <p className="my-5 flex items-center gap-3 text-[13px] text-muted">
        <span className="h-px flex-1 bg-line" aria-hidden="true" />
        {t("auth.oauth.divider")}
        <span className="h-px flex-1 bg-line" aria-hidden="true" />
      </p>
    </div>
  );
}
