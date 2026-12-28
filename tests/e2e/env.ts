/** Settings shared by the Playwright config (to start the app) and the specs (to talk to it). */
// 3100 unless E2E_PORT says otherwise, for machines where something else already listens there.
export const PORT = Number(process.env.E2E_PORT) || 3100;
export const BASE_URL = `http://localhost:${PORT}`;

/** A portal link as the dashboard shows it: the app's origin, /p/, and a 43-character token. */
export const PORTAL_URL_PATTERN = new RegExp(`^${BASE_URL}/p/[A-Za-z0-9_-]{43}$`);

/**
 * The language menu of the page on screen. After a link is followed the previous page stays in the
 * DOM, hidden (Next keeps it for the Back button), so there can be a second, invisible menu.
 */
export const LANGUAGE_MENU = '[data-testid="language-select"]:visible';

export const ADMIN = { email: "admin@clientport.test", password: "e2e-admin-password" };

export const SERVER_ENV = {
  DATABASE_URL: "file:./.data/e2e.db",
  UPLOAD_DIR: "./.data/e2e-uploads",
  APP_URL: BASE_URL,
  E2E_ADMIN_EMAIL: ADMIN.email,
  E2E_ADMIN_PASSWORD: ADMIN.password,
  STRIPE_WEBHOOK_SECRET: "whsec_e2e_stripe_secret",
  STRIPE_PRICE_PRO: "price_e2e_pro",
  STRIPE_PRICE_AGENCY: "price_e2e_agency",
  CHECKOUT_URL_PRO: "https://checkout.example.test/pro",
  CHECKOUT_URL_AGENCY: "https://checkout.example.test/agency",
  BILLING_PORTAL_URL: "https://billing.example.test/portal",
  // Placeholders: enough to show the social login buttons. No spec completes a login at a provider.
  GOOGLE_CLIENT_ID: "e2e-google-client-id",
  GOOGLE_CLIENT_SECRET: "e2e-google-client-secret",
  MICROSOFT_CLIENT_ID: "e2e-microsoft-client-id",
  MICROSOFT_CLIENT_SECRET: "e2e-microsoft-client-secret",
  GITHUB_CLIENT_ID: "e2e-github-client-id",
  GITHUB_CLIENT_SECRET: "e2e-github-client-secret",
  KAKAO_CLIENT_ID: "e2e-kakao-rest-api-key",
  KAKAO_CLIENT_SECRET: "e2e-kakao-client-secret",
  // `next start` listens on PORT.
  PORT: String(PORT),
  NEXT_TELEMETRY_DISABLED: "1",
};
