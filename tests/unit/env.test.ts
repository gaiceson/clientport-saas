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
});

describe("base URL for portal links", () => {
  const spoofed = new Headers({ host: "evil.example", "x-forwarded-host": "evil.example", "x-forwarded-proto": "https" });

  it("uses APP_URL and ignores the request's host headers", () => {
    expect(resolveBaseUrl({ NODE_ENV: "production", APP_URL: "https://portal.example.com/" }, spoofed)).toBe("https://portal.example.com");
    expect(resolveBaseUrl({ APP_URL: " https://portal.example.com " }, null)).toBe("https://portal.example.com");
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
