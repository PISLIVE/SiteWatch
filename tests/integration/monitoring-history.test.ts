import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findExpiringSsl } from "@/lib/db/queries/monitoring";
import {
  getLatestCheck,
  listLatestChecksByWebsite,
  listWebsiteChecks,
} from "@/lib/db/queries/monitoring-history";
import { createWebsite } from "@/lib/db/queries/websites";

/**
 * Monitoring-history integration tests.
 *
 * The behaviour under test is enforced by the database (RLS on
 * `monitoring_checks`, which is scoped through website ownership) and by the
 * max-timestamp subqueries, so these run against a real PostgreSQL instance.
 */

const adminUrl = process.env.DATABASE_ADMIN_URL;

if (!adminUrl) {
  throw new Error(
    "Monitoring-history integration tests require DATABASE_ADMIN_URL. " +
      "It is not set, so the suite cannot run.",
  );
}

const createdUsers: string[] = [];
const DAY_MS = 24 * 60 * 60 * 1000;

let admin: Client;

async function newUser(): Promise<string> {
  const id = `mh_${randomUUID()}`;
  createdUsers.push(id);
  await admin.query(
    `insert into "user" (id, name, email, email_verified, created_at, updated_at)
     values ($1, 'MH', $2, true, now(), now())`,
    [id, `${id}@example.test`],
  );
  return id;
}

async function insertCheck(
  websiteId: string,
  input: {
    checkedAt: Date;
    result?: "up" | "degraded" | "down";
    responseTimeMs?: number | null;
    httpStatus?: number | null;
    sslValid?: boolean | null;
    sslValidTo?: Date | null;
    sslIssuer?: string | null;
  },
): Promise<void> {
  await admin.query(
    `insert into monitoring_checks
       (id, website_id, checked_at, http_status, response_time_ms, result,
        ssl_valid, ssl_valid_to, ssl_issuer)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      randomUUID(),
      websiteId,
      input.checkedAt,
      input.httpStatus ?? 200,
      input.responseTimeMs ?? 120,
      input.result ?? "up",
      input.sslValid ?? null,
      input.sslValidTo ?? null,
      input.sslIssuer ?? null,
    ],
  );
}

beforeAll(async () => {
  admin = new Client({ connectionString: adminUrl });
  await admin.connect();
});

afterAll(async () => {
  if (createdUsers.length > 0) {
    await admin.query(`delete from "user" where id = any($1)`, [createdUsers]);
  }
  await admin.end();
});

describe("listWebsiteChecks", () => {
  it("returns the website's own checks, newest first", async () => {
    const userId = await newUser();
    const website = await createWebsite(userId, {
      name: "History",
      url: "https://history.example.test",
    });

    await insertCheck(website.id, {
      checkedAt: new Date("2026-01-01T00:00:00.000Z"),
      result: "up",
    });
    await insertCheck(website.id, {
      checkedAt: new Date("2026-01-02T00:00:00.000Z"),
      result: "down",
    });

    const checks = await listWebsiteChecks(userId, website.id);
    expect(checks).toHaveLength(2);
    expect(checks[0]?.result).toBe("down");
    expect(checks[1]?.result).toBe("up");
  });

  it("filters by `since` and respects the limit", async () => {
    const userId = await newUser();
    const website = await createWebsite(userId, {
      name: "History",
      url: "https://since.example.test",
    });

    await insertCheck(website.id, {
      checkedAt: new Date("2026-01-01T00:00:00.000Z"),
    });
    await insertCheck(website.id, {
      checkedAt: new Date("2026-02-01T00:00:00.000Z"),
    });
    await insertCheck(website.id, {
      checkedAt: new Date("2026-03-01T00:00:00.000Z"),
    });

    const since = await listWebsiteChecks(userId, website.id, {
      since: new Date("2026-02-15T00:00:00.000Z"),
    });
    expect(since).toHaveLength(1);

    const limited = await listWebsiteChecks(userId, website.id, { limit: 2 });
    expect(limited).toHaveLength(2);
    expect(limited[0]?.checkedAt.toISOString()).toBe("2026-03-01T00:00:00.000Z");
  });

  it("returns nothing for another user's website (RLS)", async () => {
    const owner = await newUser();
    const intruder = await newUser();
    const website = await createWebsite(owner, {
      name: "Private",
      url: "https://private.example.test",
    });

    await insertCheck(website.id, {
      checkedAt: new Date("2026-01-01T00:00:00.000Z"),
    });

    expect(await listWebsiteChecks(owner, website.id)).toHaveLength(1);
    expect(await listWebsiteChecks(intruder, website.id)).toHaveLength(0);
  });
});

describe("getLatestCheck", () => {
  it("returns the most recent check and is isolated by RLS", async () => {
    const owner = await newUser();
    const intruder = await newUser();
    const website = await createWebsite(owner, {
      name: "Latest",
      url: "https://latest.example.test",
    });

    await insertCheck(website.id, {
      checkedAt: new Date("2026-01-01T00:00:00.000Z"),
      result: "up",
    });
    await insertCheck(website.id, {
      checkedAt: new Date("2026-01-05T00:00:00.000Z"),
      result: "degraded",
    });

    const latest = await getLatestCheck(owner, website.id);
    expect(latest?.result).toBe("degraded");
    expect(latest?.checkedAt.toISOString()).toBe("2026-01-05T00:00:00.000Z");

    expect(await getLatestCheck(intruder, website.id)).toBeNull();
  });
});

describe("listLatestChecksByWebsite", () => {
  it("returns one latest check per website for the caller only", async () => {
    const userId = await newUser();
    const other = await newUser();

    const a = await createWebsite(userId, {
      name: "A",
      url: "https://a.example.test",
    });
    const b = await createWebsite(userId, {
      name: "B",
      url: "https://b.example.test",
    });
    const foreign = await createWebsite(other, {
      name: "Foreign",
      url: "https://foreign.example.test",
    });

    await insertCheck(a.id, {
      checkedAt: new Date("2026-01-01T00:00:00.000Z"),
      sslValidTo: new Date("2027-01-01T00:00:00.000Z"),
    });
    await insertCheck(a.id, {
      checkedAt: new Date("2026-02-01T00:00:00.000Z"),
      sslValidTo: new Date("2027-06-01T00:00:00.000Z"),
      sslIssuer: "Newest",
    });
    await insertCheck(b.id, {
      checkedAt: new Date("2026-02-01T00:00:00.000Z"),
    });
    await insertCheck(foreign.id, {
      checkedAt: new Date("2026-02-01T00:00:00.000Z"),
    });

    const rows = await listLatestChecksByWebsite(userId);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.name).sort()).toEqual(["A", "B"]);

    const aRow = rows.find((r) => r.name === "A");
    expect(aRow?.sslIssuer).toBe("Newest");
    expect(aRow?.checkedAt?.toISOString()).toBe("2026-02-01T00:00:00.000Z");
  });
});

describe("findExpiringSsl", () => {
  it("returns websites whose latest cert is expiring, skipping disabled SSL", async () => {
    const userId = await newUser();
    const expiring = await createWebsite(userId, {
      name: "Expiring",
      url: "https://expiring.example.test",
    });
    const ok = await createWebsite(userId, {
      name: "Ok",
      url: "https://ok-ssl.example.test",
    });
    const disabled = await createWebsite(userId, {
      name: "Disabled",
      url: "https://disabled-ssl.example.test",
    });

    const soon = new Date(Date.now() + 5 * DAY_MS);
    const far = new Date(Date.now() + 200 * DAY_MS);

    await insertCheck(expiring.id, {
      checkedAt: new Date(),
      sslValid: true,
      sslValidTo: soon,
    });
    await insertCheck(ok.id, {
      checkedAt: new Date(),
      sslValid: true,
      sslValidTo: far,
    });
    await insertCheck(disabled.id, {
      checkedAt: new Date(),
      sslValid: true,
      sslValidTo: soon,
    });

    await admin.query(
      `update monitoring_configs set ssl_enabled = false where website_id = $1`,
      [disabled.id],
    );

    const result = await findExpiringSsl();
    const ids = result.map((row) => row.websiteId);
    expect(ids).toContain(expiring.id);
    expect(ids).not.toContain(ok.id);
    expect(ids).not.toContain(disabled.id);
  });
});
