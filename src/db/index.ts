import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import * as schema from "./schema";

/**
 * The one database type the app codes against.
 *
 * better-sqlite3 is synchronous while libSQL and D1 are asynchronous. Drizzle's
 * query builders are awaitable in both modes, so the app treats every driver as
 * async: always `await` a query and never use `db.transaction()` (its callback
 * is sync on better-sqlite3 and unavailable on D1).
 */
export type Db = BaseSQLiteDatabase<"async", unknown, typeof schema>;

export const DB_DRIVERS = ["better-sqlite3", "libsql", "d1"] as const;
export type DbDriver = (typeof DB_DRIVERS)[number];

export const DEFAULT_DATABASE_URL = "file:./.data/clientport.db";

type Env = Record<string, string | undefined>;

const REMOTE_URL = /^(libsql|https?|wss?):/i;
/** A libSQL server on this machine (`turso dev`, sqld) normally runs without a token. */
const LOOPBACK_URL = /^[a-z]+:\/\/(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i;

/**
 * Picks the driver and rejects combinations that could only fail later with a
 * confusing error: a remote URL handed to better-sqlite3, or a remote libSQL
 * database without its auth token.
 */
export function resolveDriver(env: Env = process.env): DbDriver {
  const explicit = env.DB_DRIVER?.trim();
  if (explicit && !(DB_DRIVERS as readonly string[]).includes(explicit)) {
    throw new Error(`Unknown DB_DRIVER "${explicit}". Use one of: ${DB_DRIVERS.join(", ")}.`);
  }
  const url = env.DATABASE_URL?.trim() ?? "";
  const remote = REMOTE_URL.test(url);
  // A remote URL can only be libSQL/Turso; anything else is a local file.
  const driver = (explicit as DbDriver | undefined) ?? (remote ? "libsql" : "better-sqlite3");

  if (driver === "better-sqlite3" && remote) {
    throw new Error(
      "DATABASE_URL is a remote libSQL URL, which better-sqlite3 cannot open. Use DB_DRIVER=libsql (or leave DB_DRIVER unset) for a remote libSQL URL.",
    );
  }
  if (driver === "libsql" && remote && !LOOPBACK_URL.test(url) && !env.DATABASE_AUTH_TOKEN?.trim()) {
    throw new Error("DATABASE_AUTH_TOKEN is required when DATABASE_URL points at a remote libSQL database.");
  }
  return driver;
}

/** Turns `file:./x.db` (or a bare path) into a filesystem path. `:memory:` passes through. */
export function sqliteFilePath(url: string): string {
  const path = url.replace(/^file:/, "");
  return path === ":memory:" ? path : resolve(path);
}

export async function createBetterSqliteDb(url: string): Promise<Db> {
  const { default: Database } = await import("better-sqlite3");
  const { drizzle } = await import("drizzle-orm/better-sqlite3");
  const path = sqliteFilePath(url);
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  return drizzle(sqlite, { schema }) as unknown as Db;
}

export async function createLibsqlDb(url: string, authToken?: string): Promise<Db> {
  const { createClient } = await import("@libsql/client");
  const { drizzle } = await import("drizzle-orm/libsql");
  return drizzle(createClient({ url, authToken }), { schema }) as unknown as Db;
}

/**
 * Cloudflare D1. EXPERIMENTAL: implemented but never run, and this repository
 * ships no Workers deployment setup (no wrangler config, no OpenNext config,
 * no @opennextjs/cloudflare dependency).
 *
 * The binding is read from `globalThis[Symbol.for("__cloudflare-context__")]`,
 * the global that the OpenNext Cloudflare adapter (@opennextjs/cloudflare)
 * sets for each request; it is what that package's `getCloudflareContext()`
 * returns. Nothing else populates it, so this driver only works in a Worker
 * built with that adapter, and it breaks if the adapter changes that internal
 * symbol. Reading the global directly keeps the Cloudflare package out of the
 * Node build. The binding name defaults to `DB`.
 */
export async function createD1Db(env: Env = process.env): Promise<Db> {
  const { drizzle } = await import("drizzle-orm/d1");
  const bindingName = env.D1_BINDING ?? "DB";
  const context = (globalThis as Record<symbol, unknown>)[Symbol.for("__cloudflare-context__")] as
    | { env?: Record<string, unknown> }
    | undefined;
  const binding = context?.env?.[bindingName];
  if (!binding) {
    throw new Error(
      `D1 binding "${bindingName}" not found. DB_DRIVER=d1 only works inside a Cloudflare Worker built with @opennextjs/cloudflare.`,
    );
  }
  return drizzle(binding as Parameters<typeof drizzle>[0], { schema }) as unknown as Db;
}

export async function createDb(env: Env = process.env): Promise<Db> {
  const driver = resolveDriver(env);
  const url = env.DATABASE_URL || DEFAULT_DATABASE_URL;
  if (driver === "d1") return createD1Db(env);
  if (driver === "libsql") return createLibsqlDb(url, env.DATABASE_AUTH_TOKEN);
  return createBetterSqliteDb(url);
}

const globalForDb = globalThis as { __clientportDb?: Promise<Db> };

/** Process-wide connection, reused across requests and dev hot reloads. */
export function getDb(): Promise<Db> {
  // A D1 binding is scoped to the request, so it is never cached.
  if (resolveDriver() === "d1") return createD1Db();
  globalForDb.__clientportDb ??= createDb();
  return globalForDb.__clientportDb;
}

export { schema };
