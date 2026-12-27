/**
 * Domain errors shared by the data access layer and the API handlers.
 *
 * The `code` on each error maps onto the error codes documented in
 * `docs/API.md` §1, so the HTTP layer never has to guess a status.
 */

/**
 * The reason a website write was refused.
 */
export class WebsiteWriteError extends Error {
  constructor(
    readonly code:
      | "not_found"
      | "conflict"
      | "plan_limit_reached"
      | "validation_error",
    message: string,
  ) {
    super(message);
    this.name = "WebsiteWriteError";
  }
}

/**
 * True when the value is a `WebsiteWriteError`.
 */
export function isWebsiteWriteError(value: unknown): value is WebsiteWriteError {
  return value instanceof WebsiteWriteError;
}
