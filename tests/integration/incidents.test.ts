import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { persistCheck } from "@/lib/db/queries/monitoring";
import {
  countOpenIncidents,
  listIncidents,
  listOpenIncidents,
  listWebsiteIncidents,
} from "@/lib/db/queries/incidents";
import { createWebsite } from "@/lib/db/queries/websites";

/**
 * Incident lifecycle integration tests.
 *
 * The open/resolve decision runs inside `persistCheck`'s transaction and the
 * one-open-incident rule is a partial unique index, so these exercise a real
 * PostgreSQL instance. The read queries are checked for RLS isolation.
 */

const adminUrl = process.env.DATABASE_ADMIN_URL;

if (!adminUrl) {
  throw new Error(
    "Incident integration tests require DATABASE_ADMIN_URL. " +
      "It is not set, so the suite cannot run.",
  );
}

const createdUsers: string[] = [];
let admin: Client;

async function newUser(): Promise<string> {
  const id = `inc_${randomUUID()}`;
  createdUsers.push(id);
  await admin.query(
    `insert into "user" (id, name, email, email_verified, created_at, updated_at)
     values ($1, 'INC', $2, true, now(), now())`,
    [id, `${id}@example.test`],
  );
  return id;
}

type CheckInput = Parameters<typeof persistCheck>[0];

function failing(websiteId: string): CheckInput {
  return {
    websiteId,
    outcome: "down",
    httpStatus: null,
    responseTimeMs: null,
    errorClass: "timeout",
    sslValid: null,
    sslValidTo: null,
    sslIssuer: null,
    status: "down",
    countsAsFailure: true,
    countsAsSuccess: false,
    failureThreshold: 3,
    recoveryThreshold: 2,
  };
}

function healthy(websiteId: string): CheckInput {
  return {
    websiteId,
    outcome: "up",
    httpStatus: 200,
    responseTimeMs: 100,
    errorClass: null,
    sslValid: null,
    sslValidTo: null,
    sslIssuer: null,
    status: "operational",
    countsAsFailure: false,
    countsAsSuccess: true,
    failureThreshold: 3,
    recoveryThreshold: 2,
  };
}

async function openIncidentRows(websiteId: string) {
  const { rows } = await admin.query(
    `select * from incidents where website_id = $1 order by started_at`,
    [websiteId],
  );
  return rows as {
    id: string;
    status: "open" | "resolved";
    failed_check_count: number;
    duration_seconds: number | null;
    resolved_at: Date | null;
  }[];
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

describe("incident opening", () => {
  it("does not open before the failure threshold", async () => {
    const userId = await newUser();
    const website = await createWebsite(userId, {
      name: "Inc",
      url: "https://inc-open.example.test",
    });

    await persistCheck(failing(website.id));
    await persistCheck(failing(website.id));

    expect(await openIncidentRows(website.id)).toHaveLength(0);
  });

  it("opens exactly one incident at the threshold", async () => {
    const userId = await newUser();
    const website = await createWebsite(userId, {
      name: "Inc",
      url: "https://inc-threshold.example.test",
    });

    await persistCheck(failing(website.id));
    await persistCheck(failing(website.id));
    const third = await persistCheck(failing(website.id));

    expect(third.incidentAction).toBe("open");
    const rows = await openIncidentRows(website.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("open");
    expect(rows[0]?.failed_check_count).toBe(3);
  });

  it("increments the open incident instead of duplicating it", async () => {
    const userId = await newUser();
    const website = await createWebsite(userId, {
      name: "Inc",
      url: "https://inc-dedupe.example.test",
    });

    await persistCheck(failing(website.id));
    await persistCheck(failing(website.id));
    await persistCheck(failing(website.id));
    const fourth = await persistCheck(failing(website.id));

    expect(fourth.incidentAction).toBe("increment");
    const rows = await openIncidentRows(website.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.failed_check_count).toBe(4);
  });

  it("enforces one open incident per website at the database level", async () => {
    const userId = await newUser();
    const website = await createWebsite(userId, {
      name: "Inc",
      url: "https://inc-unique.example.test",
    });

    await admin.query(
      `insert into incidents (id, website_id, status, trigger_type, started_at)
       values ($1, $2, 'open', 'down', now())`,
      [randomUUID(), website.id],
    );

    await expect(
      admin.query(
        `insert into incidents (id, website_id, status, trigger_type, started_at)
         values ($1, $2, 'open', 'down', now())`,
        [randomUUID(), website.id],
      ),
    ).rejects.toThrow();
  });
});

describe("incident resolution", () => {
  it("keeps the incident open during partial recovery, then resolves it", async () => {
    const userId = await newUser();
    const website = await createWebsite(userId, {
      name: "Inc",
      url: "https://inc-resolve.example.test",
    });

    await persistCheck(failing(website.id));
    await persistCheck(failing(website.id));
    await persistCheck(failing(website.id));

    const firstGood = await persistCheck(healthy(website.id));
    expect(firstGood.incidentAction).toBe("none");
    expect((await openIncidentRows(website.id))[0]?.status).toBe("open");

    const secondGood = await persistCheck(healthy(website.id));
    expect(secondGood.incidentAction).toBe("resolve");

    const rows = await openIncidentRows(website.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("resolved");
    expect(rows[0]?.resolved_at).not.toBeNull();
    expect(rows[0]?.duration_seconds).not.toBeNull();
  });
});

describe("incident read queries (RLS)", () => {
  it("scopes incidents to the owning user", async () => {
    const owner = await newUser();
    const intruder = await newUser();

    const ownerSite = await createWebsite(owner, {
      name: "Owner",
      url: "https://inc-rls-owner.example.test",
    });
    const intruderSite = await createWebsite(intruder, {
      name: "Intruder",
      url: "https://inc-rls-intruder.example.test",
    });

    await admin.query(
      `insert into incidents (id, website_id, status, trigger_type, started_at)
       values ($1, $2, 'open', 'down', now())`,
      [randomUUID(), ownerSite.id],
    );
    await admin.query(
      `insert into incidents (id, website_id, status, trigger_type, started_at)
       values ($1, $2, 'open', 'down', now())`,
      [randomUUID(), intruderSite.id],
    );

    const all = await listIncidents(owner);
    expect(all).toHaveLength(1);
    expect(all[0]?.websiteName).toBe("Owner");

    expect(await listOpenIncidents(owner)).toHaveLength(1);
    expect(await countOpenIncidents(owner)).toBe(1);

    // The intruder cannot read the owner's per-website history.
    expect(await listWebsiteIncidents(intruder, ownerSite.id)).toHaveLength(0);
    expect(await listWebsiteIncidents(owner, ownerSite.id)).toHaveLength(1);
  });
});
