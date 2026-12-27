import "server-only";

import { NextResponse } from "next/server";
import type { ZodSchema } from "zod";

import { apiError } from "@/lib/api/responses";
import { getCurrentUser, type SessionUser } from "@/lib/db/session";

/**
 * Shared helpers for the REST route handlers.
 */

/** The maximum accepted request body size (64 KiB). */
export const MAX_BODY_BYTES = 64 * 1024;

/**
 * Reads the session user, or returns a 401 response.
 *
 * @returns the user, or a response to return immediately.
 */
export async function requireApiUser(): Promise<
  { user: SessionUser; response?: undefined } | { user?: undefined; response: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      response: apiError("unauthenticated", "Sign in to continue.", 401),
    };
  }
  return { user };
}

/**
 * Reads and validates a JSON request body.
 *
 * @returns the parsed value, or a response to return immediately.
 */
export async function readJsonBody<T>(
  request: Request,
  schema: ZodSchema<T>,
): Promise<
  { data: T; response?: undefined } | { data?: undefined; response: NextResponse }
> {
  const contentLength = request.headers.get("content-length");
  if (contentLength && Number.parseInt(contentLength, 10) > MAX_BODY_BYTES) {
    return {
      response: apiError("payload_too_large", "That request is too large.", 413),
    };
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      response: apiError(
        "validation_error",
        "The request body must be valid JSON.",
        400,
      ),
    };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      response: apiError(
        "validation_error",
        "The request was not valid.",
        400,
        parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      ),
    };
  }

  return { data: parsed.data };
}

/**
 * Turns an unexpected error into a 500 without leaking internals.
 */
export function internalErrorResponse(error: unknown): NextResponse {
  console.error("[api] unhandled error", error);
  return apiError(
    "internal_error",
    "Something went wrong. Try again.",
    500,
  );
}
