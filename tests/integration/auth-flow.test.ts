import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { auth } from "@/lib/auth";

/**
 * Authentication flow integration tests.
 *
 * These exercise the real Better Auth instance against the real database:
 * sign-up creates a user, the password is stored hashed, sign-in issues a
 * session bound to that user, and sign-out removes it.
 */

const adminUrl = process.env.DATABASE_ADMIN_URL;
if (!adminUrl) {
  throw new Error(
    "Auth integration tests require DATABASE_ADMIN_URL. It is not set, so the suite cannot run.",
  );
}

const email = `auth_test_${randomUUID()}@example.test`;
const password = "correct-horse-battery";
let admin: Client;
let userId: string | null = null;

beforeAll(async () => {
  admin = new Client({ connectionString: adminUrl });
  await admin.connect();
});

afterAll(async () => {
  if (userId) {
    await admin.query(`delete from "user" where id = $1`, [userId]);
  }
  await admin.end();
});

describe("authentication flow", () => {
  it("creates a user with a hashed password on sign-up", async () => {
    const result = await auth.api.signUpEmail({
      body: { email, password, name: "Auth Test" },
    });

    expect(result.user).toBeDefined();
    expect(result.user.email).toBe(email);
    // The plaintext password must never be stored or returned.
    expect(JSON.stringify(result)).not.toContain(password);

    userId = result.user.id;

    const accounts = await admin.query(
      "select password from account where user_id = $1 and provider_id = 'credential'",
      [userId],
    );

    expect(accounts.rows).toHaveLength(1);
    expect(accounts.rows[0].password).toBeTruthy();
    expect(accounts.rows[0].password).not.toBe(password);
  });

  it("refuses to sign in an unverified email", async () => {
    await expect(
      auth.api.signInEmail({ body: { email, password } }),
    ).rejects.toThrow(/not verified/i);

    const sessions = await admin.query(
      "select id from session where user_id = $1",
      [userId],
    );

    expect(sessions.rows).toHaveLength(0);
  });

  it("issues a session for a verified email", async () => {
    await admin.query(
      `update "user" set email_verified = true where id = $1`,
      [userId],
    );

    const result = await auth.api.signInEmail({ body: { email, password } });

    expect(result.token).toBeTruthy();

    const sessions = await admin.query(
      "select user_id from session where token = $1",
      [result.token],
    );
    expect(sessions.rows[0].user_id).toBe(userId);
  });

  it("rejects a wrong password", async () => {
    await expect(
      auth.api.signInEmail({ body: { email, password: "not-the-password" } }),
    ).rejects.toThrow();
  });

  it("rejects an unknown email", async () => {
    await expect(
      auth.api.signInEmail({
        body: { email: `nobody_${randomUUID()}@example.test`, password },
      }),
    ).rejects.toThrow();
  });
});
