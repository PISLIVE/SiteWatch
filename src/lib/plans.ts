/**
 * Plan limits.
 *
 * This is the single source of truth for plan entitlements. The backend
 * enforces these limits; the frontend only mirrors them for display.
 */

export type PlanName = "free" | "pro" | "agency";

export type Plan = {
  name: PlanName;
  label: string;
  websiteLimit: number | null;
  minIntervalSeconds: number;
  retentionDays: number;
  features: string[];
};

export const PLANS: Record<PlanName, Plan> = {
  free: {
    name: "free",
    label: "Free",
    websiteLimit: 5,
    minIntervalSeconds: 300,
    retentionDays: 30,
    features: [
      "5 monitored websites",
      "5-minute checks",
      "30 days of history",
      "Email outage and recovery alerts",
    ],
  },
  pro: {
    name: "pro",
    label: "Pro",
    websiteLimit: 50,
    minIntervalSeconds: 60,
    retentionDays: 365,
    features: [
      "50 monitored websites",
      "1-minute checks",
      "1 year of history",
      "Advanced notifications",
    ],
  },
  agency: {
    name: "agency",
    label: "Agency",
    websiteLimit: null,
    minIntervalSeconds: 30,
    retentionDays: 365,
    features: [
      "Unlimited monitored websites",
      "30-second checks",
      "1 year of history",
      "Client management and reporting",
    ],
  },
};

export const DEFAULT_PLAN: PlanName = "free";

export function getPlan(name: string | null | undefined): Plan {
  if (name && name in PLANS) return PLANS[name as PlanName];
  return PLANS[DEFAULT_PLAN];
}

/**
 * Returns how many more websites the user may add, or null when the plan is
 * unlimited.
 */
export function remainingWebsiteSlots(
  plan: Plan,
  currentCount: number,
): number | null {
  if (plan.websiteLimit === null) return null;
  return Math.max(0, plan.websiteLimit - currentCount);
}
