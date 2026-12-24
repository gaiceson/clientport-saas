import { rmSync } from "node:fs";
import { createDb, sqliteFilePath } from "../src/db";
import { runMigrations } from "../src/db/migrate";
import { seedAdmin } from "../src/db/seed";

/**
 * Gives every Playwright run a clean slate: a fresh SQLite file, an empty
 * uploads folder and one Free-plan admin. Refuses to touch anything that is
 * not clearly the E2E database.
 */
async function main() {
  const url = process.env.DATABASE_URL ?? "";
  const uploadDir = process.env.UPLOAD_DIR ?? "";
  if (!/e2e/.test(url) || !/e2e/.test(uploadDir)) {
    throw new Error("e2e-prepare only runs against DATABASE_URL and UPLOAD_DIR paths containing 'e2e'.");
  }
  const dbPath = sqliteFilePath(url);
  for (const suffix of ["", "-wal", "-shm"]) rmSync(dbPath + suffix, { force: true });
  rmSync(uploadDir, { recursive: true, force: true });

  await runMigrations();
  await seedAdmin(await createDb(), {
    email: process.env.E2E_ADMIN_EMAIL!,
    password: process.env.E2E_ADMIN_PASSWORD!,
    agencyName: "Northwind Studio",
  });
  console.log(`E2E database ready at ${dbPath}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
