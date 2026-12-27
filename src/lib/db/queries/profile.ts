import "server-only";

import { eq } from "drizzle-orm";

import { withUser } from "@/lib/db";
import { profiles } from "@/lib/db/schema";
import type { Profile } from "@/lib/db/schema";

/**
 * Returns the user's profile, creating it on first use.
 *
 * The profile row is a product extension of the auth user. It is created
 * lazily rather than by a database trigger so that the creation is covered by
 * the same transaction and the same RLS context as the caller.
 */
export async function ensureProfile(userId: string): Promise<Profile> {
  return withUser(userId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(profiles)
      .where(eq(profiles.id, userId))
      .limit(1);

    if (existing) return existing;

    const [created] = await tx
      .insert(profiles)
      .values({ id: userId })
      .onConflictDoNothing()
      .returning();

    if (created) return created;

    const [fallback] = await tx
      .select()
      .from(profiles)
      .where(eq(profiles.id, userId))
      .limit(1);

    if (!fallback) {
      throw new Error("Failed to create the user profile.");
    }
    return fallback;
  });
}
