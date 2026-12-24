import { defineConfig } from "drizzle-kit";

// `drizzle-kit generate` only reads the schema, so one config serves every driver.
// Migrations are applied with `npm run db:migrate` (SQLite file / Turso) or wrangler (D1).
export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "sqlite",
});
