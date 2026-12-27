"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { auth } from "@/lib/auth";

/**
 * Signs the current user out and returns them to the sign-in page.
 *
 * The session is invalidated server-side; the cookie is cleared by the
 * `nextCookies` plugin.
 */
export async function signOut() {
  await auth.api.signOut({ headers: await headers() });
  redirect("/sign-in");
}
