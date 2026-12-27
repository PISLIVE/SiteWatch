/**
 * Pricing view of the plan catalogue.
 *
 * `src/lib/plans.ts` owns the entitlement limits. This module only describes
 * how a plan is *presented* on the pricing page. Paid tiers are not purchasable
 * yet, so no prices are invented for them — the UI says what is true.
 */

import { PLANS, type Plan, type PlanName } from "./plans";

export type PlanAvailability = "available" | "planned";

export type PricingTier = {
  name: PlanName;
  label: string;
  /** Human summary of the website allowance, e.g. "5 websites". */
  websiteLimitLabel: string;
  /** Human summary of the check interval, e.g. "Every 5 minutes". */
  intervalLabel: string;
  /** Human summary of the history window, e.g. "30 days of history". */
  retentionLabel: string;
  features: string[];
  availability: PlanAvailability;
  /** Copy shown under the plan name. */
  summary: string;
  /** The single line a visitor compares between tiers. */
  priceLabel: string;
  /** Whether this tier is the one every new account starts on. */
  isDefault: boolean;
};

const AVAILABILITY: Record<PlanName, PlanAvailability> = {
  free: "available",
  pro: "planned",
  agency: "planned",
};

const SUMMARY: Record<PlanName, string> = {
  free: "Everything you need to keep a small set of sites healthy.",
  pro: "For sites that need tighter checks and a longer history.",
  agency: "For teams managing many client websites.",
};

const PRICE_LABEL: Record<PlanName, string> = {
  free: "Free",
  pro: "Coming soon",
  agency: "Coming soon",
};

export function formatWebsiteLimit(plan: Plan): string {
  if (plan.websiteLimit === null) return "Unlimited websites";
  return `${plan.websiteLimit} ${plan.websiteLimit === 1 ? "website" : "websites"}`;
}

export function formatInterval(plan: Plan): string {
  const seconds = plan.minIntervalSeconds;

  if (seconds < 60) return `Every ${seconds} seconds`;
  if (seconds === 60) return "Every minute";

  const minutes = seconds / 60;
  return `Every ${minutes} minutes`;
}

export function formatRetention(plan: Plan): string {
  const days = plan.retentionDays;
  if (days % 365 === 0) {
    const years = days / 365;
    return `${years} ${years === 1 ? "year" : "years"} of history`;
  }
  return `${days} days of history`;
}

/**
 * The tiers shown on the pricing page, cheapest first.
 */
export function getPricingTiers(): PricingTier[] {
  return (Object.keys(PLANS) as PlanName[]).map((name) => {
    const plan = PLANS[name];
    return {
      name,
      label: plan.label,
      websiteLimitLabel: formatWebsiteLimit(plan),
      intervalLabel: formatInterval(plan),
      retentionLabel: formatRetention(plan),
      features: plan.features,
      availability: AVAILABILITY[name],
      summary: SUMMARY[name],
      priceLabel: PRICE_LABEL[name],
      isDefault: name === "free",
    };
  });
}
