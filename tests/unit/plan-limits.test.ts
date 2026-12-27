import { describe, expect, it } from "vitest";

import { PLANS } from "@/lib/plans";
import {
  allowedIntervals,
  checkInterval,
  checkWebsiteLimit,
  formatIntervalSeconds,
} from "@/lib/plan-limits";

describe("checkWebsiteLimit", () => {
  it("allows a website below the limit", () => {
    expect(checkWebsiteLimit(PLANS.free, 4).allowed).toBe(true);
  });

  it("refuses a website at the limit", () => {
    const result = checkWebsiteLimit(PLANS.free, 5);
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.code).toBe("plan_limit_reached");
      expect(result.reason).toContain("Free");
    }
  });

  it("never limits the agency plan", () => {
    expect(checkWebsiteLimit(PLANS.agency, 10_000).allowed).toBe(true);
  });
});

describe("allowedIntervals", () => {
  it("starts at the plan minimum", () => {
    expect(allowedIntervals(PLANS.free)[0]).toBe(300);
    expect(allowedIntervals(PLANS.pro)[0]).toBe(60);
    expect(allowedIntervals(PLANS.agency)[0]).toBe(30);
  });

  it("never offers a faster interval than the plan allows", () => {
    for (const plan of [PLANS.free, PLANS.pro, PLANS.agency]) {
      for (const seconds of allowedIntervals(plan)) {
        expect(seconds).toBeGreaterThanOrEqual(plan.minIntervalSeconds);
      }
    }
  });
});

describe("checkInterval", () => {
  it("accepts the plan minimum", () => {
    expect(checkInterval(PLANS.free, 300).allowed).toBe(true);
  });

  it("refuses a faster interval than the plan allows", () => {
    const result = checkInterval(PLANS.free, 60);
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.code).toBe("plan_limit_reached");
  });

  it("refuses an interval that is not on the list", () => {
    expect(checkInterval(PLANS.free, 900).allowed).toBe(false);
  });

  it("accepts 30 seconds on the agency plan", () => {
    expect(checkInterval(PLANS.agency, 30).allowed).toBe(true);
  });
});

describe("formatIntervalSeconds", () => {
  it("formats seconds, minutes and hours", () => {
    expect(formatIntervalSeconds(30)).toBe("30 seconds");
    expect(formatIntervalSeconds(60)).toBe("minute");
    expect(formatIntervalSeconds(300)).toBe("5 minutes");
    expect(formatIntervalSeconds(3600)).toBe("hour");
    expect(formatIntervalSeconds(86400)).toBe("day");
  });
});
