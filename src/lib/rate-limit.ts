import { eq, lte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { rateLimits } from "@/db/schema";

export type RateLimitResult = {
  allowed: boolean;
  /** Attempts in the current window, including this one. */
  count: number;
  resetAt: Date;
};

/**
 * Counts one attempt against `key` in a fixed window: the first attempt opens a
 * window of `windowSeconds`, and attempts are refused once more than `limit`
 * have landed in it. The window does not slide, so a caller that keeps
 * hammering is let back in when it ends rather than locked out indefinitely.
 */
export async function consume(db: Db, key: string, limit: number, windowSeconds: number, now: Date = new Date()): Promise<RateLimitResult> {
  const nowMs = now.getTime();
  // Finished windows are dropped first, which also keeps the table from growing without bound.
  await db.delete(rateLimits).where(lte(rateLimits.resetAt, nowMs));
  // One statement, so concurrent attempts are each counted.
  const [row] = await db
    .insert(rateLimits)
    .values({ key: key.slice(0, 300), count: 1, resetAt: nowMs + windowSeconds * 1000 })
    .onConflictDoUpdate({ target: rateLimits.key, set: { count: sql`${rateLimits.count} + 1` } })
    .returning();
  return { allowed: row.count <= limit, count: row.count, resetAt: new Date(row.resetAt) };
}

export async function resetLimit(db: Db, key: string): Promise<void> {
  await db.delete(rateLimits).where(eq(rateLimits.key, key.slice(0, 300)));
}

/**
 * The caller's address: the first entry of X-Forwarded-For, which is the client as seen by
 * the outermost proxy. Only as trustworthy as that proxy; see "Security notes" in the README.
 */
export function clientIp(headers: Headers): string {
  const first = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return first ? first.slice(0, 64) : "unknown";
}
