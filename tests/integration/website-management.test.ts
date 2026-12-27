import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  createWebsite,
  deleteWebsite,
  getWebsite,
  listAuditLogs,
  listWebsitesWithConfig,
  setWebsiteMonitoringEnabled,
  updateWebsite,
} from "@/lib/db/queries/websites";
import { WebsiteWriteError } from "@/lib/errors";
import { resolveUserPlan } from "@/lib/plan-limits";

/**
 * Website management integration tests.
 *
 * These exercise the real data access layer against a real PostgreSQL
 * database, because the behaviour under test — RLS scoping, the unique
 * index on (user_id, url) and the plan limit checked inside the write
 * transaction — is enforced by the database, not by application code.
 *
 * Each test gets its own user so the free plan's five-website limit never
 * leaks between tests.
 */

const adminUrl = process.env.DATABASE_ADMIN_URL;

if (!adminUrl) {
  throw new Error(
    "Website management integration tests require DATABASE_ADMIN_URL. " +
      "It is not set, so the suite cannot run.",
  );
}

const createdUsers: string[] = [];

let admin: Client;

/**
 * Creates a throwaway user and returns its id.
 */
async function newUser(): Promise<string> {
  const id = `wm_${randomUUID()}`;
  createdUsers.push(id);
  await admin.query(
    `insert into "user" (id, name, email, email_verified, created_at, updated_at)
     values ($1, 'WM', $2, true, now(), now())`,
    [id, `${id}@example.test`],
  );
  return id;
}

/**
 * Runs a function and returns the `WebsiteWriteError` it threw.
 */
async function catchWriteError(
  fn: () => Promise<unknown>,
): Promise<WebsiteWriteError | null> {
  try {
    await fn();
    return null;
  } catch (error) {
    if (error instanceof WebsiteWriteError) return error;
    throw error;
  }
}

beforeAll(async () => {
  admin = new Client({ connectionString: adminUrl });
  await admin.connect();
});

afterAll(async () => {
  if (createdUsers.length > 0) {
    await admin.query(`delete from "user" where id = any($1)`, [
      createdUsers,
    ]);
  }
  await admin.end();
});

describe("createWebsite", () => {
  it("creates the website and its monitoring config", async () => {
    const userId = await newUser();
    const website = await createWebsite(userId, {
      name: "My blog",
      url: "https://blog.example.test",
    });

    expect(website.id).toBeTruthy();
    expect(website.url).toBe("https://blog.example.test");
    expect(website.host).toBe("blog.example.test");
    expect(website.config).not.toBeNull();
    expect(website.config?.intervalSeconds).toBe(300);
  });

  it("refuses a duplicate URL for the same user", async () => {
    const userId = await newUser();
    await createWebsite(userId, {
      name: "Duplicate",
      url: "https://dupe.example.test",
    });

    const error = await catchWriteError(() =>
      createWebsite(userId, {
        name: "Duplicate again",
        url: "https://dupe.example.test",
      }),
    );

    expect(error).not.toBeNull();
    expect(error?.code).toBe("conflict");
  });

  it("allows the same URL for a different user", async () => {
    const first = await newUser();
    const second = await newUser();

    await createWebsite(first, {
      name: "First",
      url: "https://shared.example.test",
    });
    const website = await createWebsite(second, {
      name: "Second",
      url: "https://shared.example.test",
    });

    expect(website.url).toBe("https://shared.example.test");
  });

  it("refuses a private address", async () => {
    const userId = await newUser();

    const error = await catchWriteError(() =>
      createWebsite(userId, {
        name: "Local",
        url: "http://127.0.0.1/admin",
      }),
    );

    expect(error).not.toBeNull();
    expect(error?.code).toBe("validation_error");
  });

  it("enforces the free plan website limit", async () => {
    const userId = await newUser();
    const plan = await resolveUserPlan(userId);
    expect(plan.name).toBe("free");

    const limit = plan.websiteLimit ?? 0;
    for (let index = 0; index < limit; index++) {
      await createWebsite(userId, {
        name: `Slot ${index}`,
        url: `https://slot-${index}.example.test`,
      });
    }

    const error = await catchWriteError(() =>
      createWebsite(userId, {
        name: "One too many",
        url: "https://one-too-many.example.test",
      }),
    );

    expect(error?.code).toBe("plan_limit_reached");
  });

  it("refuses an interval the plan does not allow", async () => {
    const userId = await newUser();

    const error = await catchWriteError(() =>
      createWebsite(userId, {
        name: "Too fast",
        url: "https://too-fast.example.test",
        intervalSeconds: 30,
      }),
    );

    expect(error?.code).toBe("plan_limit_reached");
  });
});

describe("cross-user isolation", () => {
  it("does not list another user's websites", async () => {
    const first = await newUser();
    const second = await newUser();

    await createWebsite(first, {
      name: "Mine",
      url: "https://mine.example.test",
    });
    await createWebsite(second, {
      name: "Theirs",
      url: "https://theirs.example.test",
    });

    const mine = await listWebsitesWithConfig(first);
    const theirs = await listWebsitesWithConfig(second);

    expect(mine).toHaveLength(1);
    expect(theirs).toHaveLength(1);

    const mineIds = new Set(mine.map((website) => website.id));
    for (const website of theirs) {
      expect(mineIds.has(website.id)).toBe(false);
    }
  });

  it("reports another user's website as not found", async () => {
    const first = await newUser();
    const second = await newUser();

    const target = await createWebsite(second, {
      name: "Target",
      url: "https://target.example.test",
    });

    expect(await getWebsite(first, target.id)).toBeNull();

    const updateError = await catchWriteError(() =>
      updateWebsite(first, target.id, { name: "Hijacked" }),
    );
    expect(updateError?.code).toBe("not_found");

    const toggleError = await catchWriteError(() =>
      setWebsiteMonitoringEnabled(first, target.id, false),
    );
    expect(toggleError?.code).toBe("not_found");

    const deleteError = await catchWriteError(() =>
      deleteWebsite(first, target.id),
    );
    expect(deleteError?.code).toBe("not_found");

    const still = await getWebsite(second, target.id);
    expect(still?.name).toBe("Target");
  });
});

describe("update, toggle and delete", () => {
  it("updates the name and the interval", async () => {
    const userId = await newUser();
    const website = await createWebsite(userId, {
      name: "Before",
      url: "https://update.example.test",
      intervalSeconds: 600,
    });

    const updated = await updateWebsite(userId, website.id, {
      name: "After",
      intervalSeconds: 1800,
    });

    expect(updated.name).toBe("After");
    expect(updated.config?.intervalSeconds).toBe(1800);
  });

  it("refuses an interval the plan does not allow on update", async () => {
    const userId = await newUser();
    const website = await createWebsite(userId, {
      name: "Update guard",
      url: "https://update-guard.example.test",
    });

    const error = await catchWriteError(() =>
      updateWebsite(userId, website.id, { intervalSeconds: 30 }),
    );
    expect(error?.code).toBe("plan_limit_reached");
  });

  it("toggles monitoring", async () => {
    const userId = await newUser();
    const website = await createWebsite(userId, {
      name: "Toggle",
      url: "https://toggle.example.test",
    });

    const paused = await setWebsiteMonitoringEnabled(
      userId,
      website.id,
      false,
    );
    expect(paused.monitoringEnabled).toBe(false);

    const resumed = await setWebsiteMonitoringEnabled(
      userId,
      website.id,
      true,
    );
    expect(resumed.monitoringEnabled).toBe(true);
  });

  it("deletes the website and its config", async () => {
    const userId = await newUser();
    const website = await createWebsite(userId, {
      name: "Doomed",
      url: "https://doomed.example.test",
    });

    const deleted = await deleteWebsite(userId, website.id);
    expect(deleted.id).toBe(website.id);
    expect(await getWebsite(userId, website.id)).toBeNull();

    const configs = await admin.query(
      "select count(*)::int as total from monitoring_configs where website_id = $1",
      [website.id],
    );
    expect(configs.rows[0].total).toBe(0);
  });
});

describe("audit trail", () => {
  it("records create, update, toggle and delete", async () => {
    const userId = await newUser();
    const before = (await listAuditLogs(userId)).length;

    const website = await createWebsite(userId, {
      name: "Audited",
      url: "https://audited.example.test",
    });
    await updateWebsite(userId, website.id, { name: "Audited twice" });
    await setWebsiteMonitoringEnabled(userId, website.id, false);
    await deleteWebsite(userId, website.id);

    const logs = await listAuditLogs(userId);
    expect(logs.length).toBeGreaterThan(before);

    const actions = logs.map((log) => log.action);
    expect(actions).toContain("website.created");
    expect(actions).toContain("website.updated");
    expect(actions).toContain("website.monitoring_toggled");
    expect(actions).toContain("website.deleted");

    const created = logs.find((log) => log.action === "website.created");
    expect(created?.entityId).toBe(website.id);
    expect(created?.entityType).toBe("website");
  });
});
