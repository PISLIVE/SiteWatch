/**
 * The job runner.
 *
 * Runs a batch of website checks with bounded concurrency and per-host
 * serialisation: one check per host at a time, so a slow site cannot be
 * hammered in parallel.
 */

/**
 * The options the runner is configured with.
 */
export type JobRunnerOptions = {
  /** The maximum number of checks in flight at once. */
  maxConcurrency: number;
};

/**
 * Runs jobs with bounded concurrency and per-host serialisation.
 */
export class JobRunner {
  private readonly maxConcurrency: number;

  /** The hosts currently being checked, so a host is never checked twice. */
  private readonly activeHosts = new Set<string>();

  constructor(options: JobRunnerOptions) {
    this.maxConcurrency = Math.max(1, options.maxConcurrency);
  }

  /**
   * Runs every job, respecting the concurrency limit.
   *
   * @param jobs the jobs to run
   * @param hostOf the host a job targets, used for per-host serialisation
   * @param run the work itself
   */
  async runAll<T>(
    jobs: T[],
    hostOf: (job: T) => string,
    run: (job: T) => Promise<void>,
  ): Promise<void> {
    const queue = [...jobs];

    const workers = Array.from(
      { length: Math.min(this.maxConcurrency, queue.length) },
      async () => {
        for (;;) {
          const job = queue.shift();
          if (job === undefined) return;

          const host = hostOf(job);

          // Wait for the host to become free, so a slow site is never
          // checked twice at the same time.
          while (this.activeHosts.has(host)) {
            await delay(50);
          }

          this.activeHosts.add(host);
          try {
            await run(job);
          } finally {
            this.activeHosts.delete(host);
          }
        }
      },
    );

    await Promise.all(workers);
  }
}

/**
 * A short pause.
 */
function delay(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}
