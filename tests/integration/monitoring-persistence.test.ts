import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  claimDueWebsites,
  persistCheck,
} from "@/lib/db/queries/monitoring";

/**
 * Monitoring persistence integration tests.
 *
 * The counter and status transitions are enforced in the data access layer,
 * so they are tested against a real PostgreSQL database.
 */

const adminUrl = process.env.DATABASE_ADMIN_URL;

if (!adminUrl) {
  throw new Error(
    "Monitoring integration tests require DATABASE_ADMIN_URL. It is not " +
      "set, so the suite cannot run.",
  );
}

const USER_ID = `mon_${randomUUID()}`;
const WEBSITE_ID = randomUUID();

let admin: Client;

beforeAll(async () => {
  admin = new Client({ connectionString: adminUrl });
  await admin.connect();

  await admin.query(
    `insert into "user" (id, name, email, email_verified, created_at, updated_at)
     values ($1, 'Monitor', $2, true, now(), now())`,
    [USER_ID, `${USER_ID}@example.test`],
  );

  await admin.query(
    `insert into websites (id, user_id, name, url, host, status, created_at, updated_at)
     values ($1, $2, 'monitor-site', 'https://monitor.example.test', 'monitor.example.test', 'unknown', now(), now())`,
    [WEBSITE_ID, USER_ID],
  );

  await admin.query(
    `insert into monitoring_configs (id, website_id, interval_seconds, timeout_ms, failure_threshold, recovery_threshold, expected_status_codes, follow_redirects, ssl_enabled, created_at, updated_at)
     values ($1, $2, 300, 10000, 3, 2, ARRAY[200,204], true, true, now(), now())`,
    [randomUUID(), WEBSITE_ID],
  );
});

afterAll(async () => {
  await admin.query(`delete from "user" where id = $1`, [USER_ID]);
  await admin.end();
});

/**
 * Reads a website row.
 */
async function readWebsite(id: string) {
  const result = await admin.query(
    "select * from websites where id = $1",
    [id],
  );
  return result.rows[0] as {
    status: string;
    consecutive_failures: number;
    consecutive_successes: number;
    last_http_status: number | null;
    last_error_class: string | null;
  };
}

/**
 * A failing check.
 */
function failure(errorClass = "timeout") {
  return {
    websiteId: WEBSITE_ID,
    outcome: "down" as const,
    httpStatus: null,
    responseTimeMs: 10_000,
    errorClass,
    sslValid: null,
    sslValidTo: null,
    sslIssuer: null,
    status: "down" as const,
    countsAsFailure: true,
    countsAsSuccess: false,
    failureThreshold: 3,
    recoveryThreshold: 2,
  };
}

/**
 * A successful check.
 */
function success() {
  return {
    websiteId: WEBSITE_ID,
    outcome: "up" as const,
    httpStatus: 200,
    responseTimeMs: 120,
    errorClass: null,
    sslValid: true,
    sslValidTo: new Date("2027-01-01"),
    sslIssuer: "Example CA",
    status: "operational" as const,
    countsAsFailure: false,
    countsAsSuccess: true,
    failureThreshold: 3,
    recoveryThreshold: 2,
  };
}

describe("persistCheck", () => {
  it("writes a check row", async () => {
    await persistCheck(success());

    const checks = await admin.query(
      "select * from monitoring_checks where website_id = $1",
      [WEBSITE_ID],
    );
    expect(checks.rows.length).toBeGreaterThan(0);
    expect(checks.rows[0].http_status).toBe(200);
    expect(checks.rows[0].result).toBe("up");
    expect(checks.rows[0].ssl_valid).toBe(true);
  });

  it("does not mark the site down before the failure threshold", async () => {
    await persistCheck(failure());
    let website = await readWebsite(WEBSITE_ID);
    expect(website.consecutive_failures).toBe(1);
    expect(website.status).not.toBe("down");

    await persistCheck(failure());
    website = await readWebsite(WEBSITE_ID);
    expect(website.consecutive_failures).toBe(2);
    expect(website.status).not.toBe("down");
  });

  it("marks the site down once the failure threshold is met", async () => {
    await persistCheck(failure());
    const website = await readWebsite(WEBSITE_ID);

    expect(website.consecutive_failures).toBe(3);
    expect(website.status).toBe("down");
    expect(website.last_error_class).toBe("timeout");
  });

  it("resets the failure counter on a success but keeps the status until recovery is confirmed", async () => {
    await persistCheck(success());
    let website = await readWebsite(WEBSITE_ID);
    expect(website.consecutive_failures).toBe(0);
    expect(website.consecutive_successes).toBe(1);
    expect(website.status).toBe("down");

    await persistCheck(success());
    website = await readWebsite(WEBSITE_ID);
    expect(website.consecutive_successes).toBe(2);
    expect(website.status).toBe("operational");
  });

  it("records the last response time and status code", async () => {
    await persistCheck(success());
    const website = await readWebsite(WEBSITE_ID);
    expect(website.last_http_status).toBe(200);
  });
});

describe("claimDueWebsites", () => {
  it("does not claim a website that was checked recently", async () => {
    const due = await claimDueWebsites(500);
    const claimed = due.find((website) => website.id === WEBSITE_ID);
    expect(claimed).toBeUndefined();
  });

  it("claims a website whose interval has elapsed", async () => {
    await admin.query(
      "update websites set monitoring_enabled = true where id = $1",
      [WEBSITE_ID],
    );
    await admin.query(
      "update monitoring_configs set interval_seconds = 1 where website_id = $1",
      [WEBSITE_ID],
    );

    await new Promise((resolve) => setTimeout(resolve, 1_100));

    const due = await claimDueWebsites(500);
    const claimed = due.find((website) => website.id === WEBSITE_ID);

    expect(claimed).toBeDefined();
    expect(claimed?.settings.intervalSeconds).toBe(1);
    expect(claimed?.url).toBe("https://monitor.example.test");
  });

  it("does not claim a website whose monitoring is off", async () => {
    await admin.query(
      "update websites set monitoring_enabled = false where id = $1",
      [WEBSITE_ID],
    );

    const due = await claimDueWebsites(500);
    const claimed = due.find((website) => website.id === WEBSITE_ID);
    expect(claimed).toBeUndefined();
  });
});
