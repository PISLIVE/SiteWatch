/**
 * The scheduler.
 *
 * The scheduler decides *when* work happens. It knows nothing about how a
 * check is performed, so it can be replaced by a queue-backed scheduler
 * (Redis/BullMQ) in Phase 12 without touching the checker, the classifier or
 * the incident logic.
 */

/**
 * The contract every scheduler implements.
 */
export interface Scheduler {
  /**
   * Starts the scheduler.
   *
   * @param onTick called once per cycle with the current time
   */
  start(onTick: (now: Date) => Promise<void>): void;

  /**
   * Stops the scheduler and waits for the in-flight tick to finish.
   */
  stop(): Promise<void>;

  /**
   * The current time, as the scheduler sees it.
   *
   * Injected so tests can control the clock.
   */
  now(): Date;
}

/**
 * The options the interval scheduler is configured with.
 */
export type IntervalSchedulerOptions = {
  /** The seconds between two cycles. */
  tickSeconds: number;
  /** Injected clock, for tests. */
  clock?: () => Date;
  /** Injected sleep, for tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Called when a tick throws, so the loop keeps going. */
  onError?: (error: unknown) => void;
};

/**
 * A scheduler that polls on a fixed interval.
 *
 * This is the default scheduler: the worker asks the database which
 * websites are due and checks them. It is deliberately the simplest thing
 * that works, because the free tier cannot run a queue anyway.
 */
export class IntervalScheduler implements Scheduler {
  private readonly tickSeconds: number;
  private readonly clock: () => Date;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly onError: (error: unknown) => void;

  private running = false;
  private stopped = false;
  private wake: (() => void) | null = null;

  constructor(options: IntervalSchedulerOptions) {
    this.tickSeconds = Math.max(1, options.tickSeconds);
    this.clock = options.clock ?? (() => new Date());
    this.sleep = options.sleep ?? defaultSleep;
    this.onError = options.onError ?? (() => {});
  }

  now(): Date {
    return this.clock();
  }

  start(onTick: (now: Date) => Promise<void>): void {
    if (this.running) return;
    this.running = true;
    this.stopped = false;

    void this.loop(onTick);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.running = false;
    // Wake the sleeping loop so it notices the flag immediately.
    this.wake?.();
    await this.sleep(0);
  }

  /**
   * The worker loop.
   */
  private async loop(onTick: (now: Date) => Promise<void>): Promise<void> {
    while (!this.stopped) {
      try {
        await onTick(this.clock());
      } catch (error) {
        this.onError(error);
      }

      if (this.stopped) break;
      await this.wait();
    }
  }

  /**
   * Waits for the next tick.
   *
   * The wait can be interrupted by `stop()`, so a shutdown does not have to
   * wait for a whole tick interval.
   */
  private wait(): Promise<void> {
    if (this.sleep !== defaultSleep) {
      return this.sleep(this.tickSeconds * 1000);
    }

    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.wake = null;
        resolve();
      }, this.tickSeconds * 1000);

      this.wake = () => {
        clearTimeout(timer);
        this.wake = null;
        resolve();
      };
    });
  }
}

/**
 * The default sleep, used when no sleep is injected.
 *
 * The timer is not unref'd: the worker must stay alive between ticks.
 */
function defaultSleep(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}
