import { afterEach, describe, expect, it, vi } from "vitest";
import { openBetterSqlite, resolveDriver } from "@/db";
import { register } from "@/instrumentation";
import { billingPortalUrl, resolveBaseUrl, signupAllowed, validateEnv } from "@/lib/env";
import nextConfig from "../../next.config";

const turso = { DATABASE_URL: "libsql://clientport-acme.turso.io" };
const production = { NODE_ENV: "production", APP_URL: "https://portal.example.com" };

describe("database driver guard rails", () => {
  it("rejects better-sqlite3 forced onto a remote libSQL URL", () => {
    for (const DATABASE_URL of ["libsql://db.turso.io", "https://db.turso.io", "wss://db.turso.io"]) {
      expect(() => resolveDriver({ DB_DRIVER: "better-sqlite3", DATABASE_URL, DATABASE_AUTH_TOKEN: "token" })).toThrow(
        /Use DB_DRIVER=libsql \(or leave DB_DRIVER unset\) for a remote libSQL URL/,
      );
    }
  });

  it("requires an auth token for a remote libSQL database, explicit or inferred", () => {
    expect(() => resolveDriver({ DB_DRIVER: "libsql", ...turso })).toThrow(/DATABASE_AUTH_TOKEN is required/);
    expect(() => resolveDriver({ ...turso, DATABASE_AUTH_TOKEN: "  " })).toThrow(/DATABASE_AUTH_TOKEN is required/);
    expect(resolveDriver({ DB_DRIVER: "libsql", ...turso, DATABASE_AUTH_TOKEN: "token" })).toBe("libsql");
    expect(resolveDriver({ ...turso, DATABASE_AUTH_TOKEN: "token" })).toBe("libsql");
  });

  it("does not ask for a token for a file or a libSQL server on this machine", () => {
    expect(resolveDriver({ DB_DRIVER: "libsql", DATABASE_URL: "file:./local.db" })).toBe("libsql");
    expect(resolveDriver({ DATABASE_URL: "http://127.0.0.1:8080" })).toBe("libsql");
    expect(resolveDriver({ DATABASE_URL: "http://localhost:8080" })).toBe("libsql");
    expect(() => resolveDriver({ DATABASE_URL: "http://localhost.evil.example" })).toThrow(/DATABASE_AUTH_TOKEN/);
  });
});

describe("optional better-sqlite3", () => {
  it("opens a database when the module is installed", async () => {
    const db = await openBetterSqlite(":memory:");
    expect(db.$client.prepare("select 1 as one").get()).toEqual({ one: 1 });
    db.$client.close();
  });

  it("explains what to do when the module is missing", async () => {
    const errors = [
      // Node resolving the import itself (tsx scripts, Vitest).
      Object.assign(new Error("Cannot find package 'better-sqlite3' imported from /app/node_modules/drizzle-orm/better-sqlite3/driver.js"), {
        code: "ERR_MODULE_NOT_FOUND",
      }),
      Object.assign(new Error("Cannot find module 'better-sqlite3'\nRequire stack:\n- driver.cjs"), { code: "MODULE_NOT_FOUND" }),
      // What `next start` actually throws: the bundler's runtime wraps the Node error and drops its code.
      new Error(
        "Failed to load external module drizzle-orm-4d62399e06797e94/better-sqlite3: Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'better-sqlite3' imported from /app/node_modules/drizzle-orm/better-sqlite3/driver.js",
      ),
    ];
    for (const error of errors) {
      const failed = openBetterSqlite(":memory:", () => Promise.reject(error));
      await expect(failed).rejects.toThrow(/better-sqlite3 is not installed\. Use DB_DRIVER=libsql or DB_DRIVER=d1, or run `npm ci`/);
      await expect(failed).rejects.toMatchObject({ cause: error });
    }
  });

  it("gives the same advice when the native binding was never compiled", async () => {
    const unbuilt = async () => ({
      drizzle: () => {
        throw new Error("Could not locate the bindings file. Tried: build/Release/better_sqlite3.node");
      },
    });
    await expect(openBetterSqlite(":memory:", unbuilt as never)).rejects.toThrow(/better-sqlite3 is not installed/);
  });

  it("does not disguise other failures", async () => {
    const otherModule = () => Promise.reject(Object.assign(new Error("Cannot find package 'drizzle-orm'"), { code: "ERR_MODULE_NOT_FOUND" }));
    await expect(openBetterSqlite(":memory:", otherModule)).rejects.toThrow(/Cannot find package 'drizzle-orm'/);
    await expect(openBetterSqlite("/no/such/dir/x.db")).rejects.toThrow(/directory does not exist/);
  });
});

describe("validateEnv", () => {
  it("accepts an empty development environment", () => {
    expect(validateEnv({})).toEqual({ warnings: [] });
    expect(validateEnv({ NODE_ENV: "development" })).toEqual({ warnings: [] });
  });

  it("requires APP_URL in production", () => {
    expect(() => validateEnv({ NODE_ENV: "production" })).toThrow(/APP_URL is required in production/);
    expect(validateEnv(production)).toEqual({ warnings: [] });
  });

  it("warns that an http:// APP_URL turns off Secure cookies in production", () => {
    const { warnings } = validateEnv({ NODE_ENV: "production", APP_URL: "http://localhost:3000" });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/not marked Secure/);
    expect(validateEnv({ NODE_ENV: "development", APP_URL: "http://localhost:3000" }).warnings).toEqual([]);
  });

  it("rejects an APP_URL that is not an http(s) origin", () => {
    expect(() => validateEnv({ APP_URL: "portal.example.com" })).toThrow(/APP_URL must be a full origin/);
    expect(() => validateEnv({ APP_URL: "ftp://portal.example.com" })).toThrow(/APP_URL must be a full origin/);
  });

  it("checks what each driver needs", () => {
    expect(() => validateEnv({ ...production, ...turso })).toThrow(/DATABASE_AUTH_TOKEN is required/);
    expect(() => validateEnv({ ...production, DB_DRIVER: "better-sqlite3", ...turso })).toThrow(/DB_DRIVER=libsql/);
    expect(() => validateEnv({ ...production, STORAGE_DRIVER: "s3", S3_BUCKET: "uploads" })).toThrow(
      /STORAGE_DRIVER=s3 needs S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY/,
    );
    expect(() => validateEnv({ ...production, STORAGE_DRIVER: "gcs" })).toThrow(/Unknown STORAGE_DRIVER/);
    expect(
      validateEnv({
        ...production,
        ...turso,
        DATABASE_AUTH_TOKEN: "token",
        STORAGE_DRIVER: "s3",
        S3_BUCKET: "uploads",
        S3_ACCESS_KEY_ID: "key",
        S3_SECRET_ACCESS_KEY: "secret",
      }),
    ).toEqual({ warnings: [] });
  });

  it("reports every problem at once", () => {
    let message = "";
    try {
      validateEnv({ NODE_ENV: "production", DB_DRIVER: "postgres", STORAGE_DRIVER: "s3" });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/^Invalid environment configuration:/);
    expect(message).toMatch(/Unknown DB_DRIVER "postgres"/);
    expect(message).toMatch(/STORAGE_DRIVER=s3 needs S3_BUCKET/);
    expect(message).toMatch(/APP_URL is required in production/);
  });

  it("warns about the local defaults on Vercel, where the filesystem does not persist", () => {
    const { warnings } = validateEnv({ ...production, VERCEL: "1" });
    expect(warnings).toHaveLength(2);
    expect(warnings.join(" ")).toMatch(/Turso/);
    expect(warnings.join(" ")).toMatch(/STORAGE_DRIVER=s3/);
  });

  it("warns when APP_URL carries a path or query, and names the origin that is used", () => {
    for (const APP_URL of ["https://portal.example.com/dashboard", "https://portal.example.com/app/", "https://portal.example.com/?ref=1", "https://portal.example.com/#top"]) {
      const { warnings } = validateEnv({ NODE_ENV: "production", APP_URL });
      expect(warnings, APP_URL).toHaveLength(1);
      expect(warnings[0]).toContain("APP_URL should be an origin with no path or query");
      expect(warnings[0]).toContain(`got "${APP_URL}"`);
      expect(warnings[0]).toContain("Only https://portal.example.com is used");
    }
    // A trailing slash and an explicit port are still just an origin.
    for (const APP_URL of ["https://portal.example.com", "https://portal.example.com/", "https://portal.example.com:8443"]) {
      expect(validateEnv({ NODE_ENV: "production", APP_URL }).warnings, APP_URL).toEqual([]);
    }
    // Reported outside production too, next to the http:// warning when both apply.
    expect(validateEnv({ APP_URL: "http://localhost:3000/login" }).warnings).toHaveLength(1);
    expect(validateEnv({ NODE_ENV: "production", APP_URL: "http://localhost:3000/login" }).warnings).toHaveLength(2);
  });
});

describe("validateEnv billing warnings", () => {
  const creem = {
    ...production,
    CHECKOUT_URL_PRO: "https://www.creem.io/payment/prod_pro",
    CHECKOUT_URL_AGENCY: "https://www.creem.io/payment/prod_agency",
    CREEM_WEBHOOK_SECRET: "creem-test-secret",
    CREEM_PRODUCT_PRO: "prod_pro",
    CREEM_PRODUCT_AGENCY: "prod_agency",
    BILLING_PORTAL_URL: "https://creem.io/my-orders/login",
  };
  const without = (env: Record<string, string>, ...keys: string[]) => Object.fromEntries(Object.entries(env).filter(([key]) => !keys.includes(key)));
  const warningsFor = (env: Record<string, string>) => validateEnv(env).warnings;

  it("is silent when billing is not configured at all, and when it is configured completely", () => {
    expect(warningsFor(production)).toEqual([]);
    expect(warningsFor(creem)).toEqual([]);
    expect(
      warningsFor({
        ...production,
        CHECKOUT_URL_PRO: "https://buy.stripe.com/test_pro",
        CHECKOUT_URL_AGENCY: "https://buy.stripe.com/test_agency",
        STRIPE_WEBHOOK_SECRET: "stripe-test-secret",
        STRIPE_PRICE_PRO: "price_pro",
        STRIPE_PRICE_AGENCY: "price_agency",
        BILLING_PORTAL_URL_PRO: "https://billing.stripe.com/p/login/pro",
        BILLING_PORTAL_URL_AGENCY: "https://billing.stripe.com/p/login/agency",
      }),
    ).toEqual([]);
  });

  it("warns when only one of the two checkout links is set", () => {
    const warnings = warningsFor(without(creem, "CHECKOUT_URL_AGENCY"));
    expect(warnings).toEqual([expect.stringMatching(/^CHECKOUT_URL_AGENCY is not set while the other checkout link is, so the Agency plan cannot be bought/)]);
    expect(warningsFor(without(creem, "CHECKOUT_URL_PRO"))).toEqual([expect.stringMatching(/^CHECKOUT_URL_PRO is not set .* the Pro plan cannot be bought/)]);
  });

  it("warns when checkout links are set without the provider's webhook secret", () => {
    const warnings = warningsFor(without(creem, "CREEM_WEBHOOK_SECRET"));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/creem links but CREEM_WEBHOOK_SECRET is not set/);
    expect(warnings[0]).toMatch(/answers 503/);
    // A secret for a different provider does not help the links that are configured.
    const wrongSecret = warningsFor({ ...without(creem, "CREEM_WEBHOOK_SECRET"), STRIPE_WEBHOOK_SECRET: "stripe-test-secret" });
    expect(wrongSecret.join("\n")).toMatch(/CREEM_WEBHOOK_SECRET is not set/);
  });

  it("warns when a webhook secret is set but there are no checkout links", () => {
    const warnings = warningsFor({ ...production, CREEM_WEBHOOK_SECRET: "creem-test-secret" });
    expect(warnings).toEqual([expect.stringMatching(/^CREEM_WEBHOOK_SECRET is set but CHECKOUT_URL_PRO and CHECKOUT_URL_AGENCY are not/)]);
  });

  it("warns about a checkout link that is not an http(s) URL", () => {
    const warnings = warningsFor({ ...creem, CHECKOUT_URL_PRO: "javascript:alert(1)" });
    expect(warnings).toEqual([expect.stringMatching(/^CHECKOUT_URL_PRO is not an http\(s\) URL, so the Pro plan cannot be bought/)]);
    expect(warningsFor({ ...production, CHECKOUT_URL_PRO: "creem.io/payment/prod_pro" }).join("\n")).toMatch(/CHECKOUT_URL_PRO is not an http\(s\) URL/);
  });

  it("warns that Creem links without product ids trust metadata the buyer can edit", () => {
    const warnings = warningsFor(without(creem, "CREEM_PRODUCT_PRO", "CREEM_PRODUCT_AGENCY"));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/CREEM_PRODUCT_PRO and CREEM_PRODUCT_AGENCY are not set/);
    expect(warnings[0]).toMatch(/metadata\[plan_tier\], which the buyer can edit/);
  });

  it("warns about each plan whose product id is missing", () => {
    expect(warningsFor(without(creem, "CREEM_PRODUCT_AGENCY"))).toEqual([
      expect.stringMatching(/^CREEM_PRODUCT_AGENCY is not set, so a creem payment for the Agency plan cannot be matched/),
    ]);
    const polar = {
      ...production,
      CHECKOUT_URL_PRO: "https://buy.polar.sh/polar_cl_pro",
      CHECKOUT_URL_AGENCY: "https://buy.polar.sh/polar_cl_agency",
      POLAR_WEBHOOK_SECRET: "polar-test-secret",
      BILLING_PORTAL_URL: "https://polar.sh/acme/portal",
    };
    expect(warningsFor(polar)).toEqual([expect.stringMatching(/^POLAR_PRODUCT_PRO is not set/), expect.stringMatching(/^POLAR_PRODUCT_AGENCY is not set/)]);
  });

  it("checks the provider chosen by BILLING_PROVIDER, and flags a value it does not know", () => {
    const customDomain = { ...creem, CHECKOUT_URL_PRO: "https://pay.example.com/pro", CHECKOUT_URL_AGENCY: "https://pay.example.com/agency" };
    // The host says nothing, so the only configured webhook secret decides: Creem.
    expect(warningsFor(customDomain)).toEqual([]);
    expect(warningsFor({ ...customDomain, BILLING_PROVIDER: "polar" }).join("\n")).toMatch(/polar links but POLAR_WEBHOOK_SECRET is not set/);
    const unknown = warningsFor({ ...creem, BILLING_PROVIDER: "paddle" });
    expect(unknown).toEqual([expect.stringMatching(/^BILLING_PROVIDER="paddle" is not one of .*It is ignored/)]);
  });

  it("warns when the two links belong to different providers", () => {
    const warnings = warningsFor({ ...creem, CHECKOUT_URL_AGENCY: "https://buy.stripe.com/test_agency" });
    expect(warnings.join("\n")).toMatch(/belong to different payment providers \(creem, stripe\)/);
    expect(warnings.join("\n")).toMatch(/stripe links but STRIPE_WEBHOOK_SECRET is not set/);
    expect(warnings.join("\n")).toMatch(/STRIPE_PRICE_AGENCY is not set/);
  });

  it("warns when paying agencies would have no way to cancel", () => {
    expect(warningsFor(without(creem, "BILLING_PORTAL_URL"))).toEqual([expect.stringMatching(/^No usable BILLING_PORTAL_URL for Pro and Agency/)]);
    expect(warningsFor({ ...without(creem, "BILLING_PORTAL_URL"), BILLING_PORTAL_URL_PRO: "https://creem.io/my-orders/login" })).toEqual([
      expect.stringMatching(/^No usable BILLING_PORTAL_URL for Agency/),
    ]);
  });

  it("never turns a billing gap into a startup failure", () => {
    expect(() => validateEnv({ ...production, CHECKOUT_URL_PRO: "not a url", BILLING_PROVIDER: "paddle", STRIPE_WEBHOOK_SECRET: "x" })).not.toThrow();
  });
});

describe("base URL for portal links", () => {
  const spoofed = new Headers({ host: "evil.example", "x-forwarded-host": "evil.example", "x-forwarded-proto": "https" });

  it("uses APP_URL and ignores the request's host headers", () => {
    expect(resolveBaseUrl({ NODE_ENV: "production", APP_URL: "https://portal.example.com/" }, spoofed)).toBe("https://portal.example.com");
    expect(resolveBaseUrl({ APP_URL: " https://portal.example.com " }, null)).toBe("https://portal.example.com");
  });

  it("keeps only the origin of APP_URL, so a pasted path or query cannot break portal links", () => {
    expect(resolveBaseUrl({ APP_URL: "https://portal.example.com/dashboard?tab=1#top" }, null)).toBe("https://portal.example.com");
    expect(resolveBaseUrl({ APP_URL: "https://Portal.Example.com:8443/app/" }, null)).toBe("https://portal.example.com:8443");
    expect(resolveBaseUrl({ APP_URL: "http://localhost:3000/" }, null)).toBe("http://localhost:3000");
  });

  it("refuses to build a link from request headers in production", () => {
    expect(() => resolveBaseUrl({ NODE_ENV: "production" }, spoofed)).toThrow(/APP_URL is not set/);
    expect(() => resolveBaseUrl({ NODE_ENV: "production", APP_URL: "  " }, spoofed)).toThrow(/APP_URL is not set/);
  });

  it("falls back to the request's host outside production", () => {
    expect(resolveBaseUrl({ NODE_ENV: "development" }, new Headers({ host: "localhost:3000" }))).toBe("http://localhost:3000");
    expect(resolveBaseUrl({}, new Headers({ host: "preview.example.dev" }))).toBe("https://preview.example.dev");
  });
});

describe("subscription management link", () => {
  const portal = "https://billing.stripe.com/p/login/test_123";

  it("is never offered on the Free plan", () => {
    expect(billingPortalUrl("free", { BILLING_PORTAL_URL: portal })).toBeNull();
  });

  it("prefers the per-plan URL and falls back to the shared one", () => {
    const env = { BILLING_PORTAL_URL: portal, BILLING_PORTAL_URL_AGENCY: "https://polar.sh/acme/portal" };
    expect(billingPortalUrl("pro", env)).toBe(portal);
    expect(billingPortalUrl("agency", env)).toBe("https://polar.sh/acme/portal");
    expect(billingPortalUrl("pro", { BILLING_PORTAL_URL_PRO: "https://creem.io/my-orders/login" })).toBe("https://creem.io/my-orders/login");
  });

  it("is absent when nothing is configured or the value is not an http(s) link", () => {
    expect(billingPortalUrl("pro", {})).toBeNull();
    expect(billingPortalUrl("agency", { BILLING_PORTAL_URL: "  " })).toBeNull();
    expect(billingPortalUrl("pro", { BILLING_PORTAL_URL: "javascript:alert(1)" })).toBeNull();
  });
});

describe("signup switch", () => {
  it("is open by default and closed by ALLOW_SIGNUP=false", () => {
    expect(signupAllowed({})).toBe(true);
    expect(signupAllowed({ ALLOW_SIGNUP: "true" })).toBe(true);
    expect(signupAllowed({ ALLOW_SIGNUP: "" })).toBe(true);
    for (const value of ["false", "FALSE", " false ", "0", "no", "off"]) expect(signupAllowed({ ALLOW_SIGNUP: value })).toBe(false);
  });
});

describe("security headers", () => {
  const headersFor = async (source: string) => {
    const rules = await nextConfig.headers!();
    return Object.fromEntries(rules.find((rule) => rule.source === source)?.headers.map((header) => [header.key, header.value]) ?? []);
  };

  it("sends HSTS, a framing/plugin/base CSP and the existing hardening headers on every route", async () => {
    expect(await headersFor("/:path*")).toEqual({
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
      "Content-Security-Policy": "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
    });
  });

  it("keeps portal pages and API routes out of referrers and search indexes", async () => {
    const strict = { "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };
    expect(await headersFor("/p/:path*")).toEqual(strict);
    expect(await headersFor("/api/:path*")).toEqual(strict);
  });
});

describe("startup check (instrumentation)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const brokenProduction = () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "");
    vi.stubEnv("DB_DRIVER", "");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("STORAGE_DRIVER", "");
  };

  it("exits the process when the configuration is invalid", async () => {
    brokenProduction();
    const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await register();
    expect(exit).toHaveBeenCalledWith(1);
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/APP_URL is required in production/));
  });

  it("is skipped during next build", async () => {
    brokenProduction();
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
    await register();
    expect(exit).not.toHaveBeenCalled();
  });

  it("logs warnings and lets the server start", async () => {
    brokenProduction();
    vi.stubEnv("APP_URL", "http://localhost:3000");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
    await register();
    expect(exit).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[env\] APP_URL uses http:\/\//));
  });
});
