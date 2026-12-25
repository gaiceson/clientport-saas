/**
 * Runs once when a server instance starts, before it accepts requests.
 * A misconfigured deployment stops here with the full list of problems.
 */
export async function register(): Promise<void> {
  // `next build` loads this file too, on a machine that does not have (or need) the runtime configuration.
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { validateEnv } = await import("@/lib/env");
    try {
      for (const warning of validateEnv().warnings) console.warn(`[env] ${warning}`);
    } catch (error) {
      // Throwing from here only makes Next.js log the error and answer every request with a 500.
      // Exiting lets the process manager or platform see the failed start.
      console.error(`[env] ${error instanceof Error ? error.message : error}`);
      process.exit(1);
    }
  }
}
