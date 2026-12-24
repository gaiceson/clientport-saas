import "./load-env";
import { createDb } from "../src/db";
import { seedAdmin } from "../src/db/seed";

async function main() {
  const email = process.env.SEED_ADMIN_EMAIL ?? "admin@clientport.test";
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password || password.length < 8) {
    throw new Error("Set SEED_ADMIN_PASSWORD (at least 8 characters) in .env before seeding.");
  }
  const result = await seedAdmin(await createDb(), { email, password, agencyName: process.env.SEED_AGENCY_NAME });
  console.log(result === "created" ? `Created admin ${email}.` : `Admin ${email} already exists; nothing changed.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
