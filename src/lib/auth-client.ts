"use client";

import { createAuthClient } from "better-auth/react";

/**
 * The browser-side auth client.
 *
 * The base URL is derived from the page origin, never hardcoded, so the same
 * bundle works on localhost, a preview host and production.
 */
export const authClient = createAuthClient({
  baseURL: typeof window === "undefined" ? undefined : window.location.origin,
});

export const { signIn, signUp, signOut, useSession } = authClient;
