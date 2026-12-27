import "server-only";

import { NextResponse } from "next/server";

import { isWebsiteWriteError } from "@/lib/errors";

/**
 * The API response envelope, as documented in `docs/API.md` §1.
 *
 * Success: `{ "data": ... }`
 * Failure: `{ "error": { "code": ..., "message": ..., "details": ... } }`
 */

export type ApiErrorCode =
  | "validation_error"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "payload_too_large"
  | "rate_limited"
  | "internal_error";

export type ApiErrorBody = {
  error: {
    code: ApiErrorCode;
    message: string;
    details?: unknown;
  };
};

/**
 * Returns a success response with the given payload.
 */
export function apiData<T>(data: T, status = 200): NextResponse {
  return NextResponse.json({ data }, { status });
}

/**
 * Returns an error response.
 *
 * The message is written for the end user; internal details never appear
 * here. They are logged server-side instead.
 */
export function apiError(
  code: ApiErrorCode,
  message: string,
  status: number,
  details?: unknown,
): NextResponse {
  const body: ApiErrorBody = { error: { code, message } };
  if (details !== undefined) body.error.details = details;
  return NextResponse.json(body, { status });
}

/**
 * Maps a thrown `WebsiteWriteError` onto the documented error codes.
 */
export function apiErrorFromWriteError(
  error: unknown,
): NextResponse | null {
  if (!isWebsiteWriteError(error)) return null;

  switch (error.code) {
    case "not_found":
      return apiError("not_found", "That website was not found.", 404);
    case "conflict":
      return apiError("conflict", error.message, 409);
    case "plan_limit_reached":
      return apiError("forbidden", error.message, 403);
    case "validation_error":
      return apiError("validation_error", error.message, 400);
  }
}
