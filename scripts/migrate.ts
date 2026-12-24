import "./load-env";
import { resolveDriver } from "../src/db";
import { runMigrations } from "../src/db/migrate";

async function main() {
  await runMigrations();
  console.log(`Migrations applied (${resolveDriver()}).`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
