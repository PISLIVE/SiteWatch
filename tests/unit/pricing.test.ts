import { describe, expect, it } from "vitest";

import { PLANS } from "@/lib/plans";
import {
  formatInterval,
  formatRetention,
  formatWebsiteLimit,
  getPricingTiers,
} from "@/lib/pricing";

describe("formatWebsiteLimit", () => {
  it("pluralises a finite limit", () => {
    expect(formatWebsiteLimit(PLANS.free)).toBe("5 websites");
    expect(formatWebsiteLimit(PLANS.pro)).toBe("50 websites");
  });

  it("uses the singular for a limit of one", () => {
    expect(formatWebsiteLimit({ ...PLANS.free, websiteLimit: 1 })).toBe(
      "1 website",
    );
  });

  it("describes an unlimited limit", () => {
    expect(formatWebsiteLimit(PLANS.agency)).toBe("Unlimited websites");
  });
});

describe("formatInterval", () => {
  it("renders seconds below a minute", () => {
    expect(formatInterval(PLANS.agency)).toBe("Every 30 seconds");
  });

  it("renders exactly one minute in words", () => {
    expect(formatInterval(PLANS.pro)).toBe("Every minute");
  });

  it("renders larger intervals in minutes", () => {
    expect(formatInterval(PLANS.free)).toBe("Every 5 minutes");
  });
});

describe("formatRetention", () => {
  it("renders a year-based window in years", () => {
    expect(formatRetention(PLANS.pro)).toBe("1 year of history");
    expect(formatRetention(PLANS.agency)).toBe("1 year of history");
  });

  it("renders a day-based window in days", () => {
    expect(formatRetention(PLANS.free)).toBe("30 days of history");
  });
});

describe("getPricingTiers", () => {
  const tiers = getPricingTiers();

  it("returns one tier per configured plan, cheapest first", () => {
    expect(tiers.map((tier) => tier.name)).toEqual(["free", "pro", "agency"]);
  });

  it("marks only the free tier as purchasable", () => {
    expect(
      tiers.filter((tier) => tier.availability === "available").map((t) => t.name),
    ).toEqual(["free"]);
  });

  it("does not invent a price for a planned tier", () => {
    const planned = tiers.filter((tier) => tier.availability === "planned");
    expect(planned.length).toBeGreaterThan(0);
    for (const tier of planned) {
      expect(tier.priceLabel).toBe("Coming soon");
    }
  });

  it("carries the plan features through to the view", () => {
    for (const tier of tiers) {
      expect(tier.features).toEqual(PLANS[tier.name].features);
    }
  });

  it("flags the free tier as the default", () => {
    expect(tiers.filter((tier) => tier.isDefault).map((tier) => tier.name)).toEqual(
      ["free"],
    );
  });
});
