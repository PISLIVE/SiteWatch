/**
 * One-off smoke check for the monitoring worker.
 *
 * Creates a throwaway user with a website pointing at a real host, runs one
 * worker cycle, and prints what was written. The user and the website are
 * removed afterwards.
 */

import { randomUUID } from "node:crypto";

import { Client } from "pg";

import { runCycle } from "../src/workers/index";

const USER_ID = `smoke_${randomUUID()}`;
const WEBSITE_ID = randomUUID();

const admin = new Client({
  connectionString: process.env.DATABASE_ADMIN_URL as string,
});

await admin.connect();

await admin.query(
  `insert into "user" (id, name, email, email_verified, created_at, updated_at)
   values ($1, 'Worker smoke', $2, true, now(), now())`,
  [USER_ID, `${USER_ID}@example.test`],
);

await admin.query(
  `insert into websites (id, user_id, name, url, host, status, created_at, updated_at)
   values ($1, $2, 'worker-smoke', 'https://example.com', 'example.com', 'unknown', now(), now())`,
  [WEBSITE_ID, USER_ID],
);

await admin.query(
  `insert into monitoring_configs (id, website_id, interval_seconds, timeout_ms, failure_threshold, recovery_threshold, expected_status_codes, follow_redirects, ssl_enabled, created_at, updated_at)
   values ($1, $2, 300, 10000, 3, 2, ARRAY[200,201,204,301,302,304,401,403,404,405,410], true, true, now(), now())`,
  [randomUUID(), WEBSITE_ID],
);

try {
  await runCycle();

  const checks = await admin.query(
    "select * from monitoring_checks where website_id = $1 order by checked_at desc",
    [WEBSITE_ID],
  );
  const website = await admin.query(
    "select status, consecutive_failures, consecutive_successes, last_http_status, last_response_time_ms, last_error_class from websites where id = $1",
    [WEBSITE_ID],
  );

  console.log("CHECKS:", checks.rows);
  console.log("WEBSITE:", website.rows);
} finally {
  await admin.query(`delete from "user" where id = $1`, [USER_ID]);
  await admin.end();
}
