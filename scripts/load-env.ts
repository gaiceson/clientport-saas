import { existsSync } from "node:fs";

// Scripts run outside Next.js, so they load the same env files Next would.
// Variables already set in the shell win, then .env.local, then .env.
for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) process.loadEnvFile(file);
}
