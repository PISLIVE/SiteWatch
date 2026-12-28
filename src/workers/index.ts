/**
 * The monitoring worker.
 *
 * Runs as an independent Node process — never inside a web request and never
 * inside a function that only runs when someone loads a page.
 *
 * Usage:
 *   bun run src/workers/index.ts
 *
 * The loop claims the websites that are due, checks them with bounded
 * concurrency, and sleeps until the next cycle. `SIGTERM` stops the loop
 * gracefully, letting the in-flight checks finish.
 */

import {
  claimDueWebsites,
  findExpiringSsl,
} from "@/lib/db/queries/monitoring";
import { JobRunner } from "@/lib/monitoring/job-runner";
import { runCheck } from "@/lib/monitoring/pipeline";
import { IntervalScheduler } from "@/lib/monitoring/scheduler";
import type { DueWebsite } from "@/lib/monitoring/types";

/**
 * The seconds between two check cycles.
 */
const TICK_SECONDS = Number(process.env.MONITOR_TICK_SECONDS ?? 30);

/**
 * The maximum number of simultaneous checks.
 */
const MAX_CONCURRENCY = Number(process.env.MONITOR_MAX_CONCURRENCY ?? 10);

/**
 * How long a graceful shutdown may take before the process exits anyway.
 */
const SHUTDOWN_TIMEOUT_MS = 30_000;

/**
 * Writes a structured log line.
 */
function log(
  level: "info" | "warn" | "error",
  component: string,
  message: string,
  fields: Record<string, unknown> = {},
) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    component,
    message,
    ...fields,
  };
  const line = JSON.stringify(entry);
  if (level === "error") console.error(line);
  else console.log(line);
}

/**
 * Runs one cycle: claim the due websites and check them.
 */
export async function runCycle(): Promise<void> {
  const due = await claimDueWebsites();
  if (due.length === 0) {
    log("info", "worker", "no websites are due");
    return;
  }

  const runner = new JobRunner({ maxConcurrency: MAX_CONCURRENCY });

  await runner.runAll(
    due,
    (website: DueWebsite) => website.host,
    async (website) => {
      try {
        const result = await runCheck(website);
        log("info", "worker", "checked website", {
          websiteId: result.websiteId,
          outcome: result.outcome,
          status: result.status,
          httpStatus: result.httpStatus,
          responseTimeMs: result.responseTimeMs,
          errorClass: result.errorClass,
          incidentAction: result.incidentAction,
        });
      } catch (error) {
        log("error", "worker", "check failed", {
          websiteId: website.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    },
  );

  log("info", "worker", "cycle complete", { checked: due.length });

  await reportSslWarnings();
}

/**
 * Logs the certificates that are expired or inside the warning window.
 *
 * Detection only: the actual email is Phase 8. This runs every cycle so a
 * newly expiring certificate is noticed promptly, and a failure here never
 * fails the cycle.
 */
async function reportSslWarnings(): Promise<void> {
  try {
    const expiring = await findExpiringSsl();
    if (expiring.length === 0) return;

    log("warn", "worker", "ssl certificates expiring", {
      count: expiring.length,
      websiteIds: expiring.map((site) => site.websiteId),
    });
  } catch (error) {
    log("error", "worker", "ssl expiry detection failed", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Starts the worker.
 */
export function main() {
  const scheduler = new IntervalScheduler({
    tickSeconds: TICK_SECONDS,
    onError: (error) => {
      log("error", "worker", "cycle failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    },
  });

  scheduler.start(async (now) => {
    log("info", "worker", "cycle started", { now: now.toISOString() });
    await runCycle();
  });

  log("info", "worker", "worker started", {
    tickSeconds: TICK_SECONDS,
    maxConcurrency: MAX_CONCURRENCY,
  });

  let shuttingDown = false;

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;

    log("info", "worker", "shutting down", { signal });

    const timer = setTimeout(() => {
      log("warn", "worker", "shutdown timed out, exiting");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);

    await scheduler.stop();
    clearTimeout(timer);
    log("info", "worker", "worker stopped");
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

// Only start when this file is the entrypoint, so the module can be
// imported by tests without starting a loop.
if (process.argv[1] && process.argv[1].includes("workers/index")) {
  main();
}
