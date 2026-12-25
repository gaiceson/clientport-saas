import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveDriver } from "@/db";
import { register } from "@/instrumentation";
import { validateEnv } from "@/lib/env";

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
