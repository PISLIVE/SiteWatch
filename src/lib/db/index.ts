
import "server-only";

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { sql } from "drizzle-orm";

import * as authSchema from "./schema/auth-schema";
import * as domainSchema from "./schema";

export const schema = { ...authSchema, ...domainSchema };

const connectionString = process.env.DATABASE_URL;
const adminConnectionString = process.env.DATABASE_ADMIN_URL;

if (!connectionString) {
  throw new Error(
    "DATABASE_URL is not set. Copy .env.example to .env.local and fill it in.",
  );
}

/**
 * The runtime pool connects as a restricted role that does not have BYPASSRLS,
 * so Row Level Security policies are enforced by Postgres, not just by
 * application code.
 */
export const pool = new Pool({
  connectionString,
  max: Number(process.env.DATABASE_POOL_MAX ?? 10),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

export const db = drizzle(pool, { schema });

/**
 * The privileged pool. It bypasses RLS and is reserved for the monitoring
 * worker, migrations and administrative scripts. It must never be reachable
 * from a request handler.
 */
export const adminDb = adminConnectionString
  ? drizzle(new Pool({ connectionString: adminConnectionString, max: 5 }), {
      schema,
    })
  : null;

export type Db = typeof db;
export type AdminDb = NonNullable<typeof adminDb>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Runs a unit of work inside a transaction that pins the calling user.
 *
 * `app.user_id` is a session GUC read by every RLS policy. Setting it with
 * `SET LOCAL` scopes it to the transaction, so a pooled connection never leaks
 * one request's identity into the next.
 */
export async function withUser<T>(
  userId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    return fn(tx);
  });
}

/**
 * The current identity inside an RLS transaction, or null when the session
 * GUC is unset.
 */
export async function currentUserId(tx: Tx): Promise<string | null> {
  const result = await tx.execute<{ app_user_id: string | null }>(
    sql`select current_setting('app.user_id', true) as app_user_id`,
  );
  return result.rows[0]?.app_user_id ?? null;
}
