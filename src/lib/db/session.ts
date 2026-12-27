import "server-only";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { auth } from "@/lib/auth";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string | null;
};

/**
 * Reads the current session from the request cookies.
 *
 * The session is always validated server-side. Client-side auth state is never
 * treated as proof of identity.
 */
export async function getSession() {
  return auth.api.getSession({ headers: await headers() });
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const session = await getSession();
  if (!session?.user) return null;

  return {
    id: session.user.id,
    name: session.user.name,
    email: session.user.email,
    emailVerified: session.user.emailVerified,
    image: session.user.image ?? null,
  };
}

/**
 * Returns the signed-in user, or redirects to the sign-in page.
 *
 * Used by server components that render private data. API routes and server
 * actions must call `getCurrentUser()` instead and return a 401, because a
 * redirect is not a valid API response.
 */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");
  return user;
}
