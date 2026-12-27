import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Row Level Security integration tests.
 *
 * These run against a real PostgreSQL database because RLS is a database
 * feature — there is no meaningful unit-test substitute for it.
 *
 * The tests need two connection strings:
 *   DATABASE_URL       — the restricted application role (no BYPASSRLS)
 *   DATABASE_ADMIN_URL — the owner role, used only to seed and clean up
 *
 * When they are missing the suite fails loudly rather than passing silently.
 */

const appUrl = process.env.DATABASE_URL;
const adminUrl = process.env.DATABASE_ADMIN_URL;

if (!appUrl || !adminUrl) {
  throw new Error(
    "RLS integration tests require DATABASE_URL and DATABASE_ADMIN_URL. " +
      "They are not set, so the suite cannot run.",
  );
}

const USER_A = `rls_a_${randomUUID()}`;
const USER_B = `rls_b_${randomUUID()}`;
const WEBSITE_A = randomUUID();
const WEBSITE_B = randomUUID();
const CONFIG_A = randomUUID();

let app: Client;
let admin: Client;

async function asUser<T>(
  userId: string | null,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  await app.query("begin");
  if (userId) {
    await app.query(`select set_config('app.user_id', $1, true)`, [userId]);
  }
  try {
    return await fn(app);
  } finally {
    await app.query("commit");
  }
}

beforeAll(async () => {
  app = new Client({ connectionString: appUrl });
  admin = new Client({ connectionString: adminUrl });
  await app.connect();
  await admin.connect();

  await admin.query(
    `insert into "user" (id, name, email, email_verified, created_at, updated_at)
     values ($1, 'RLS A', $2, true, now(), now()), ($3, 'RLS B', $4, true, now(), now())`,
    [USER_A, `${USER_A}@example.test`, USER_B, `${USER_B}@example.test`],
  );

  await admin.query(
    `insert into websites (id, user_id, name, url, host, status, created_at, updated_at)
     values ($1, $2, 'rls-site-a', 'https://a.example.test', 'a.example.test', 'unknown', now(), now()),
            ($3, $4, 'rls-site-b', 'https://b.example.test', 'b.example.test', 'unknown', now(), now())`,
    [WEBSITE_A, USER_A, WEBSITE_B, USER_B],
  );

  await admin.query(
    `insert into monitoring_configs (id, website_id, interval_seconds, timeout_ms, failure_threshold, recovery_threshold, expected_status_codes, follow_redirects, ssl_enabled, created_at, updated_at)
     values ($1, $2, 300, 10000, 3, 2, ARRAY[200,204], true, true, now(), now())`,
    [CONFIG_A, WEBSITE_A],
  );
});

afterAll(async () => {
  await admin.query(`delete from "user" where id = any($1)`, [[USER_A, USER_B]]);
  await app.end();
  await admin.end();
});

describe("application role privileges", () => {
  it("must not have BYPASSRLS", async () => {
    const result = await app.query(
      "select rolbypassrls from pg_roles where rolname = current_user",
    );

    expect(result.rows[0]?.rolbypassrls).toBe(false);
  });

  it("must not be able to bypass RLS by resetting the identity", async () => {
    // Even with the GUC set, the role is subject to the policies.
    const result = await asUser(USER_B, (client) =>
      client.query("select id, user_id from websites order by id"),
    );

    expect(result.rows.map((row) => row.user_id)).toEqual([USER_B]);
  });
});

describe("tenant isolation on websites", () => {
  it("shows a user only their own websites", async () => {
    const result = await asUser(USER_A, (client) =>
      client.query("select id, user_id from websites order by id"),
    );

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].user_id).toBe(USER_A);
  });

  it("returns nothing when no identity is pinned", async () => {
    const result = await asUser(null, (client) =>
      client.query("select id from websites"),
    );

    expect(result.rows).toHaveLength(0);
  });

  it("blocks inserting a row owned by another user", async () => {
    await expect(
      asUser(USER_B, (client) =>
        client.query(
          `insert into websites (id, user_id, name, url, host, status, created_at, updated_at)
           values ($1, $2, 'rls-hijack', 'https://hijack.example.test', 'hijack.example.test', 'unknown', now(), now())`,
          [randomUUID(), USER_A],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("blocks updating another user's website", async () => {
    const result = await asUser(USER_B, (client) =>
      client.query("update websites set name = 'hijacked' where id = $1 returning id", [
        WEBSITE_A,
      ]),
    );

    expect(result.rowCount).toBe(0);
  });

  it("blocks deleting another user's website", async () => {
    // RLS filters the row out of the statement rather than raising, so the
    // delete silently affects nothing and the row survives.
    const result = await asUser(USER_B, (client) =>
      client.query("delete from websites where id = $1 returning id", [WEBSITE_A]),
    );

    expect(result.rowCount).toBe(0);

    const survivor = await admin.query("select id from websites where id = $1", [
      WEBSITE_A,
    ]);
    expect(survivor.rows).toHaveLength(1);
  });

  it("lets a user update their own website", async () => {
    const result = await asUser(USER_A, (client) =>
      client.query("update websites set name = 'renamed' where id = $1 returning id", [
        WEBSITE_A,
      ]),
    );

    expect(result.rowCount).toBe(1);
  });
});

describe("tenant isolation on child tables", () => {
  it("exposes monitoring configs of the user's own website", async () => {
    const result = await asUser(USER_A, (client) =>
      client.query("select id from monitoring_configs"),
    );

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].id).toBe(CONFIG_A);
  });

  it("hides monitoring configs of another user's website", async () => {
    const result = await asUser(USER_B, (client) =>
      client.query("select id from monitoring_configs"),
    );

    expect(result.rows).toHaveLength(0);
  });

  it("blocks inserting a config for another user's website", async () => {
    await expect(
      asUser(USER_B, (client) =>
        client.query(
          `insert into monitoring_configs (id, website_id, interval_seconds, timeout_ms, failure_threshold, recovery_threshold, expected_status_codes, follow_redirects, ssl_enabled, created_at, updated_at)
           values ($1, $2, 300, 10000, 3, 2, ARRAY[200], true, true, now(), now())`,
          [randomUUID(), WEBSITE_A],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
  });
});

describe("tenant isolation on user-owned tables", () => {
  it("scopes profiles to the caller", async () => {
    await admin.query(
      `insert into profiles (id, display_name) values ($1, 'A') on conflict (id) do nothing`,
      [USER_A],
    );

    const result = await asUser(USER_B, (client) =>
      client.query("select id from profiles"),
    );

    expect(result.rows).toHaveLength(0);
  });

  it("scopes notifications to the caller", async () => {
    const result = await asUser(USER_B, (client) =>
      client.query("select id from notifications"),
    );

    expect(result.rows).toHaveLength(0);
  });

  it("scopes audit logs to the caller", async () => {
    const result = await asUser(USER_B, (client) =>
      client.query("select id from audit_logs"),
    );

    expect(result.rows).toHaveLength(0);
  });
});
