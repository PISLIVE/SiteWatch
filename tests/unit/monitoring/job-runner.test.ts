import { describe, expect, it } from "vitest";

import { JobRunner } from "@/lib/monitoring/job-runner";

/**
 * The job runner must never run more than the configured number of checks at
 * once, and must never check the same host twice in parallel.
 */

describe("JobRunner", () => {
  it("runs every job", async () => {
    const runner = new JobRunner({ maxConcurrency: 4 });
    const done: number[] = [];

    await runner.runAll(
      [1, 2, 3, 4, 5],
      (job) => `host-${job}`,
      async (job) => {
        done.push(job);
      },
    );

    expect(done.sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it("keeps the number of simultaneous jobs within the limit", async () => {
    const runner = new JobRunner({ maxConcurrency: 3 });
    let inFlight = 0;
    let peak = 0;

    await runner.runAll(
      Array.from({ length: 12 }, (_, index) => index),
      (job) => `host-${job}`,
      async () => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 5));
        inFlight -= 1;
      },
    );

    expect(peak).toBeLessThanOrEqual(3);
  });

  it("never checks the same host twice at the same time", async () => {
    const runner = new JobRunner({ maxConcurrency: 8 });
    let inFlightPerHost = 0;
    let overlapped = false;

    const jobs = [
      { id: 1, host: "a.example" },
      { id: 2, host: "a.example" },
      { id: 3, host: "b.example" },
      { id: 4, host: "a.example" },
    ];

    await runner.runAll(
      jobs,
      (job) => job.host,
      async (job) => {
        if (job.host === "a.example") {
          inFlightPerHost += 1;
          if (inFlightPerHost > 1) overlapped = true;
          await new Promise((resolve) => setTimeout(resolve, 10));
          inFlightPerHost -= 1;
        }
      },
    );

    expect(overlapped).toBe(false);
  });

  it("continues after a job throws", async () => {
    const runner = new JobRunner({ maxConcurrency: 2 });
    const done: number[] = [];

    await expect(
      runner.runAll(
        [1, 2, 3],
        (job) => `host-${job}`,
        async (job) => {
          if (job === 2) throw new Error("job failed");
          done.push(job);
        },
      ),
    ).rejects.toThrow("job failed");

    expect(done).toContain(1);
  });
});
