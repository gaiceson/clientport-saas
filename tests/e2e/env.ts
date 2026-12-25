/** Settings shared by the Playwright config (to start the app) and the specs (to talk to it). */
export const PORT = 3100;
export const BASE_URL = `http://localhost:${PORT}`;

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
  NEXT_TELEMETRY_DISABLED: "1",
};
