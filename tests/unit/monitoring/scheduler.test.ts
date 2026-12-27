import { describe, expect, it } from "vitest";

import { IntervalScheduler } from "@/lib/monitoring/scheduler";

/**
 * The scheduler decides when work happens; it must keep ticking when a tick
 * fails, and it must stop promptly.
 *
 * The injected sleep yields to the macrotask queue, so the timers in the
 * test are never starved by a tight loop.
 */

function yieldToEventLoop() {
  return new Promise<void>((resolve) => setTimeout(resolve, 1));
}

describe("IntervalScheduler", () => {
  it("ticks immediately and then on the interval", async () => {
    let ticks = 0;
    const scheduler = new IntervalScheduler({
      tickSeconds: 60,
      sleep: yieldToEventLoop,
      clock: () => new Date("2026-01-01T00:00:00Z"),
    });

    scheduler.start(async () => {
      ticks += 1;
    });

    await new Promise((resolve) => setTimeout(resolve, 30));
    await scheduler.stop();

    expect(ticks).toBeGreaterThanOrEqual(2);
  });

  it("keeps ticking when a tick throws", async () => {
    let ticks = 0;
    let errors = 0;

    const scheduler = new IntervalScheduler({
      tickSeconds: 60,
      sleep: yieldToEventLoop,
      onError: () => {
        errors += 1;
      },
    });

    scheduler.start(async () => {
      ticks += 1;
      throw new Error("tick failed");
    });

    await new Promise((resolve) => setTimeout(resolve, 30));
    await scheduler.stop();

    expect(ticks).toBeGreaterThanOrEqual(2);
    expect(errors).toBe(ticks);
  });

  it("stops the loop", async () => {
    let ticks = 0;
    const scheduler = new IntervalScheduler({
      tickSeconds: 60,
      sleep: yieldToEventLoop,
    });

    scheduler.start(async () => {
      ticks += 1;
    });

    await new Promise((resolve) => setTimeout(resolve, 20));
    await scheduler.stop();
    const afterStop = ticks;

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(ticks).toBe(afterStop);
  });

  it("uses the injected clock", () => {
    const now = new Date("2026-06-01T12:00:00Z");
    const scheduler = new IntervalScheduler({
      tickSeconds: 30,
      clock: () => now,
    });
    expect(scheduler.now()).toEqual(now);
  });

  it("never runs two ticks at the same time", async () => {
    let inFlight = 0;
    let overlapped = false;

    const scheduler = new IntervalScheduler({
      tickSeconds: 60,
      sleep: yieldToEventLoop,
    });

    scheduler.start(async () => {
      inFlight += 1;
      if (inFlight > 1) overlapped = true;
      await yieldToEventLoop();
      inFlight -= 1;
    });

    await new Promise((resolve) => setTimeout(resolve, 30));
    await scheduler.stop();

    expect(overlapped).toBe(false);
  });
});
