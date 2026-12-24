import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { createMemoryDb } from "@/db/migrate";
import { agencies, type Agency, type PlanTier, type User } from "@/db/schema";
import { createAccount } from "@/lib/services/accounts";
import type { FileStorage } from "@/lib/storage";

export class MemoryStorage implements FileStorage {
  readonly files = new Map<string, Uint8Array>();
  async put(key: string, data: Uint8Array) {
    this.files.set(key, data);
  }
  async get(key: string) {
    return this.files.get(key) ?? null;
  }
  async delete(key: string) {
    this.files.delete(key);
  }
}

let counter = 0;

/** A fresh in-memory database with one agency and its admin user. */
export async function setup(planTier: PlanTier = "free"): Promise<{ db: Db; agency: Agency; user: User }> {
  const db = await createMemoryDb();
  const account = await newAccount(db, planTier);
  return { db, ...account };
}

export async function newAccount(db: Db, planTier: PlanTier = "free"): Promise<{ agency: Agency; user: User }> {
  counter += 1;
  const { agency, user } = await createAccount(db, {
    agencyName: `Studio ${counter}`,
    name: "Admin",
    email: `admin${counter}@example.com`,
    password: "correct horse battery",
  });
  if (planTier === "free") return { agency, user };
  const [upgraded] = await db.update(agencies).set({ planTier }).where(eq(agencies.id, agency.id)).returning();
  return { agency: upgraded, user };
}

export const DAY = 24 * 60 * 60 * 1000;
