import { resolve } from "node:path";
import { DEFAULT_DATABASE_URL, resolveDriver, sqliteFilePath, type Db } from "./index";

export const MIGRATIONS_FOLDER = resolve(process.cwd(), "drizzle");

type Env = Record<string, string | undefined>;

/** Applies pending SQL migrations for the configured driver. D1 is migrated with wrangler instead. */
export async function runMigrations(env: Env = process.env): Promise<void> {
  const driver = resolveDriver(env);
  const url = env.DATABASE_URL || DEFAULT_DATABASE_URL;

  if (driver === "d1") {
    throw new Error("D1 is migrated with wrangler: `npx wrangler d1 migrations apply <database> --remote`.");
  }
  if (driver === "libsql") {
    const { createClient } = await import("@libsql/client");
    const { drizzle } = await import("drizzle-orm/libsql");
    const { migrate } = await import("drizzle-orm/libsql/migrator");
    const client = createClient({ url, authToken: env.DATABASE_AUTH_TOKEN });
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
    client.close();
    return;
  }

  const { mkdirSync } = await import("node:fs");
  const { dirname } = await import("node:path");
  const { default: Database } = await import("better-sqlite3");
  const { drizzle } = await import("drizzle-orm/better-sqlite3");
  const { migrate } = await import("drizzle-orm/better-sqlite3/migrator");
  const path = sqliteFilePath(url);
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  migrate(drizzle(sqlite), { migrationsFolder: MIGRATIONS_FOLDER });
  sqlite.close();
}

/** Fresh in-memory database with the full schema applied. Used by unit tests. */
export async function createMemoryDb(): Promise<Db> {
  const { default: Database } = await import("better-sqlite3");
  const { drizzle } = await import("drizzle-orm/better-sqlite3");
  const { migrate } = await import("drizzle-orm/better-sqlite3/migrator");
  const schema = await import("./schema");
  const sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return db as unknown as Db;
}
