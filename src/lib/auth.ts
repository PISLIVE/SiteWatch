import "server-only";

import { appendFileSync } from "node:fs";

import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";

import { db } from "./db";
import * as authSchema from "./db/schema/auth-schema";

/**
 * Auth emails are logged to the server console during development because no
 * mail provider is wired up yet. Production replaces `logAuthEmail` with the
 * Resend provider (see `src/lib/notifications`), keeping the message bodies
 * identical.
 *
 * `AUTH_EMAIL_LOG_FILE` additionally appends each message to a file, which is
 * handy when the console output is not directly readable (containers, CI).
 */
function logAuthEmail(subject: string, to: string, url: string) {
  const line = `[auth:email] to=${to} subject=${subject} url=${url}`;
  console.info(line);

  const logFile = process.env.AUTH_EMAIL_LOG_FILE;
  if (logFile) {
    try {
      appendFileSync(logFile, `${line}\n`);
    } catch {
      // Never fail an auth request because the debug log could not be written.
    }
  }
}

/**
 * Resolves the public origin of the application.
 *
 * `BETTER_AUTH_URL` wins in production. Otherwise the origin is derived from
 * the incoming request so preview hosts, localhost and tunnels all work
 * without hardcoding a host.
 */
function resolveAppOrigin(request?: Request): string {
  if (process.env.BETTER_AUTH_URL) return process.env.BETTER_AUTH_URL;

  const forwardedHost = request?.headers.get("x-forwarded-host");
  const host = forwardedHost ?? request?.headers.get("host");
  if (host) {
    const proto =
      request?.headers.get("x-forwarded-proto") ??
      (host.startsWith("localhost") || host.startsWith("127.0.0.1")
        ? "http"
        : "https");
    return `${proto}://${host}`;
  }

  return "http://localhost:4000";
}

const isProduction = process.env.NODE_ENV === "production";

export const auth = betterAuth({
  appName: "SiteWatch",
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: authSchema,
  }),
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: {
    allowedHosts: [
      "localhost:*",
      "127.0.0.1:*",
      "*.app",
      "*.dev",
      "*.ai",
      "*.e2b.dev",
    ],
    fallback: process.env.BETTER_AUTH_URL ?? "http://localhost:4000",
  },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    autoSignIn: false,
    minPasswordLength: 10,
    maxPasswordLength: 128,
    sendResetPassword: async ({ user, token }, request) => {
      // The provider's default link points at the API endpoint, which answers
      // with JSON. Point it at the product page instead so the user lands on a
      // form rather than a raw response.
      const origin = resolveAppOrigin(request);
      logAuthEmail(
        "Reset your SiteWatch password",
        user.email,
        `${origin}/reset-password?token=${encodeURIComponent(token)}`,
      );
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: false,
    expiresIn: 60 * 60 * 24,
    sendVerificationEmail: async ({ user, url }) => {
      // Better Auth builds the verification link with its own default
      // callback URL. Point it back at the sign-in page so the user lands on
      // a real screen instead of the marketing home page.
      const verificationUrl = new URL(url);
      verificationUrl.searchParams.set("callbackURL", "/sign-in?verified=true");
      logAuthEmail(
        "Verify your SiteWatch email",
        user.email,
        verificationUrl.toString(),
      );
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
    cookieCache: {
      enabled: true,
      maxAge: 60 * 5,
    },
  },
  advanced: {
    useSecureCookies: isProduction,
    defaultCookieAttributes: isProduction
      ? { sameSite: "lax", httpOnly: true, secure: true }
      : { sameSite: "none", httpOnly: true, secure: true, partitioned: true },
  },
  trustedOrigins: isProduction
    ? [process.env.APP_URL ?? "http://localhost:4000"]
    : undefined,
  plugins: [nextCookies()],
});

export type Session = typeof auth.$Infer.Session;
export type AuthUser = typeof auth.$Infer.Session.user;
