import { describe, expect, it } from "vitest";

import {
  DEFAULT_PLAN,
  PLANS,
  getPlan,
  remainingWebsiteSlots,
} from "@/lib/plans";

describe("getPlan", () => {
  it("falls back to the free plan for unknown or missing names", () => {
    expect(getPlan(undefined).name).toBe(DEFAULT_PLAN);
    expect(getPlan("enterprise").name).toBe(DEFAULT_PLAN);
    expect(getPlan(null).name).toBe(DEFAULT_PLAN);
  });

  it("returns the requested plan", () => {
    expect(getPlan("pro").name).toBe("pro");
    expect(getPlan("agency")).toBe(PLANS.agency);
  });
});

describe("plan limits", () => {
  it("caps the free plan at five websites", () => {
    expect(PLANS.free.websiteLimit).toBe(5);
  });

  it("does not allow a faster interval than the plan permits", () => {
    expect(PLANS.free.minIntervalSeconds).toBe(300);
    expect(PLANS.pro.minIntervalSeconds).toBe(60);
    expect(PLANS.agency.minIntervalSeconds).toBe(30);
  });

  it("computes the remaining website slots", () => {
    expect(remainingWebsiteSlots(PLANS.free, 2)).toBe(3);
    expect(remainingWebsiteSlots(PLANS.free, 5)).toBe(0);
    expect(remainingWebsiteSlots(PLANS.free, 9)).toBe(0);
  });

  it("reports unlimited slots for the agency plan", () => {
    expect(remainingWebsiteSlots(PLANS.agency, 1000)).toBeNull();
  });
});
