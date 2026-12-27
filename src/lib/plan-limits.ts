/**
 * Plan resolution and enforcement.
 *
 * `src/lib/plans.ts` holds the static limit table. This module resolves the
 * plan a user is actually on (from their subscription row) and enforces the
 * limits server-side. The frontend only mirrors these numbers for display —
 * every decision is made here, in the data access layer.
 */

import "server-only";

import { eq } from "drizzle-orm";

import { withUser } from "@/lib/db";
import { subscriptions } from "@/lib/db/schema";
import { getPlan, type Plan } from "@/lib/plans";

/**
 * The plan a user is on.
 *
 * A user without a subscription row is on the free plan: the row is created
 * lazily so a new account is never without entitlements.
 */
export async function resolveUserPlan(userId: string): Promise<Plan> {
  return withUser(userId, async (tx) => {
    const [subscription] = await tx
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, userId))
      .limit(1);

    if (subscription) return getPlan(subscription.plan);

    const [created] = await tx
      .insert(subscriptions)
      .values({ userId, plan: "free", status: "active" })
      .onConflictDoNothing()
      .returning();

    if (created) return getPlan(created.plan);

    const [fallback] = await tx
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, userId))
      .limit(1);

    return getPlan(fallback?.plan);
  });
}

/**
 * The outcome of a plan limit check.
 */
export type PlanLimitResult =
  | { allowed: true }
  | { allowed: false; reason: string; code: "plan_limit_reached" };

/**
 * Checks whether one more website may be added.
 *
 * @param plan the user's plan
 * @param currentCount how many websites the user already has
 */
export function checkWebsiteLimit(
  plan: Plan,
  currentCount: number,
): PlanLimitResult {
  if (plan.websiteLimit === null) return { allowed: true };
  if (currentCount < plan.websiteLimit) return { allowed: true };

  return {
    allowed: false,
    code: "plan_limit_reached",
    reason: `The ${plan.label} plan monitors up to ${plan.websiteLimit} websites. Remove a website to add another.`,
  };
}

/**
 * The intervals a plan may be checked at, in seconds.
 *
 * A plan defines a minimum interval; the accepted values are the plan's
 * minimum and the coarser intervals above it.
 */
export function allowedIntervals(plan: Plan): number[] {
  return [30, 60, 300, 600, 1800, 3600, 21600, 86400].filter(
    (seconds) => seconds >= plan.minIntervalSeconds,
  );
}

/**
 * Checks a requested check interval against the plan.
 */
export function checkInterval(
  plan: Plan,
  intervalSeconds: number,
): PlanLimitResult {
  if (allowedIntervals(plan).includes(intervalSeconds)) return { allowed: true };

  return {
    allowed: false,
    code: "plan_limit_reached",
    reason: `The ${plan.label} plan checks every ${formatIntervalSeconds(plan.minIntervalSeconds)} or less often.`,
  };
}

/**
 * Formats an interval in seconds for a user-facing message.
 */
export function formatIntervalSeconds(seconds: number): string {
  if (seconds < 60) return `${seconds} seconds`;
  if (seconds === 60) return "minute";

  const minutes = seconds / 60;
  if (minutes < 60) return `${minutes} minutes`;

  const hours = minutes / 60;
  if (hours === 1) return "hour";
  if (hours === 24) return "day";
  return `${hours} hours`;
}

/**
 * Ensures a subscription row exists for the user.
 *
 * Used by the data access layer so plan enforcement always has a row to read.
 */
export async function ensureSubscription(userId: string): Promise<void> {
  await withUser(userId, async (tx) => {
    await tx
      .insert(subscriptions)
      .values({ userId, plan: "free", status: "active" })
      .onConflictDoNothing();
  });
}
