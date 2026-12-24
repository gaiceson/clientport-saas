import { eq } from "drizzle-orm";
import { createAccount } from "@/lib/services/accounts";
import type { Db } from "./index";
import { users } from "./schema";

/** Creates the admin account if its email is not registered yet. Safe to run repeatedly. */
export async function seedAdmin(
  db: Db,
  input: { email: string; password: string; name?: string; agencyName?: string },
): Promise<"created" | "exists"> {
  const email = input.email.trim().toLowerCase();
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (existing) return "exists";
  await createAccount(db, {
    email,
    password: input.password,
    name: input.name ?? "Admin",
    agencyName: input.agencyName ?? "Demo Agency",
  });
  return "created";
}
