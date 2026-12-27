import { relations, sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth-schema";

/**
 * Profile extension for the auth user (1:1).
 *
 * Better Auth owns identity (email, verification, password). This table holds
 * the product-specific profile fields. A row is created lazily by the data
 * access layer on first write, so a user always has a profile before it owns
 * anything.
 */
export const profiles = pgTable("profiles", {
  id: text("id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  displayName: text("display_name"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const profilesRelations = relations(profiles, ({ one }) => ({
  user: one(user, {
    fields: [profiles.id],
    references: [user.id],
  }),
}));

export type Profile = typeof profiles.$inferSelect;
export type NewProfile = typeof profiles.$inferInsert;

export const websiteStatusEnum = pgEnum("website_status", [
  "operational",
  "degraded",
  "down",
  "unknown",
  "paused",
]);

export const checkResultEnum = pgEnum("check_result", ["up", "degraded", "down"]);

export const errorClassEnum = pgEnum("error_class", [
  "dns_failure",
  "connection_refused",
  "timeout",
  "tls_error",
  "http_error",
  "response_too_large",
  "blocked_address",
  "unknown",
]);

export const incidentStatusEnum = pgEnum("incident_status", ["open", "resolved"]);

export const incidentTriggerEnum = pgEnum("incident_trigger", [
  "down",
  "degraded",
  "ssl",
]);

export const notificationTypeEnum = pgEnum("notification_type", [
  "down",
  "recovery",
  "ssl_expiry",
]);

export const notificationStatusEnum = pgEnum("notification_status", [
  "pending",
  "sent",
  "failed",
]);

export const planEnum = pgEnum("plan", ["free", "pro", "agency"]);

export const subscriptionStatusEnum = pgEnum("subscription_status", [
  "active",
  "trialing",
  "past_due",
  "canceled",
]);

export const usageMetricEnum = pgEnum("usage_metric", [
  "website_count",
  "check_count",
  "email_sent",
]);

export const digestEnum = pgEnum("digest_mode", ["none", "immediate"]);

/**
 * A monitored website owned by exactly one user.
 */
export const websites = pgTable(
  "websites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    url: text("url").notNull(),
    host: text("host").notNull(),
    status: websiteStatusEnum("status").notNull().default("unknown"),
    monitoringEnabled: boolean("monitoring_enabled").notNull().default(true),
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    consecutiveSuccesses: integer("consecutive_successes").notNull().default(0),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    lastStatusChangeAt: timestamp("last_status_change_at", { withTimezone: true }),
    lastResponseTimeMs: integer("last_response_time_ms"),
    lastHttpStatus: integer("last_http_status"),
    lastErrorClass: errorClassEnum("last_error_class"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("websites_user_id_idx").on(table.userId),
    uniqueIndex("websites_user_id_url_idx").on(table.userId, table.url),
  ],
);

/**
 * Monitoring configuration for a website (1:1).
 */
export const monitoringConfigs = pgTable(
  "monitoring_configs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    websiteId: uuid("website_id")
      .notNull()
      .references(() => websites.id, { onDelete: "cascade" }),
    intervalSeconds: integer("interval_seconds").notNull().default(300),
    timeoutMs: integer("timeout_ms").notNull().default(10000),
    failureThreshold: integer("failure_threshold").notNull().default(3),
    recoveryThreshold: integer("recovery_threshold").notNull().default(2),
    expectedStatusCodes: integer("expected_status_codes")
      .array()
      .notNull()
      .default(sql`ARRAY[200,201,204,301,302,304,401,403,404,405,410]`),
    followRedirects: boolean("follow_redirects").notNull().default(true),
    sslEnabled: boolean("ssl_enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("monitoring_configs_website_id_idx").on(table.websiteId),
  ],
);

/**
 * Append-only monitoring history.
 */
export const monitoringChecks = pgTable(
  "monitoring_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    websiteId: uuid("website_id")
      .notNull()
      .references(() => websites.id, { onDelete: "cascade" }),
    checkedAt: timestamp("checked_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    httpStatus: integer("http_status"),
    responseTimeMs: integer("response_time_ms"),
    errorClass: errorClassEnum("error_class"),
    result: checkResultEnum("result").notNull(),
    sslValid: boolean("ssl_valid"),
    sslValidTo: timestamp("ssl_valid_to", { withTimezone: true }),
    sslIssuer: text("ssl_issuer"),
  },
  (table) => [
    index("monitoring_checks_website_id_checked_at_idx").on(
      table.websiteId,
      table.checkedAt.desc(),
    ),
  ],
);

/**
 * Incidents. At most one open incident per website.
 */
export const incidents = pgTable(
  "incidents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    websiteId: uuid("website_id")
      .notNull()
      .references(() => websites.id, { onDelete: "cascade" }),
    status: incidentStatusEnum("status").notNull().default("open"),
    triggerType: incidentTriggerEnum("trigger_type").notNull().default("down"),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    durationSeconds: integer("duration_seconds"),
    cause: text("cause"),
    failedCheckCount: integer("failed_check_count").notNull().default(0),
  },
  (table) => [
    index("incidents_website_id_started_at_idx").on(
      table.websiteId,
      table.startedAt.desc(),
    ),
    uniqueIndex("incidents_one_open_per_website_idx")
      .on(table.websiteId)
      .where(sql`status = 'open'`),
  ],
);

/**
 * Notification delivery log with de-duplication.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    websiteId: uuid("website_id").references(() => websites.id, {
      onDelete: "cascade",
    }),
    incidentId: uuid("incident_id").references(() => incidents.id, {
      onDelete: "set null",
    }),
    type: notificationTypeEnum("type").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    status: notificationStatusEnum("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("notifications_dedupe_key_idx").on(table.dedupeKey),
    index("notifications_user_id_created_at_idx").on(
      table.userId,
      table.createdAt.desc(),
    ),
  ],
);

/**
 * Per-user notification preferences (1:1).
 */
export const notificationPreferences = pgTable(
  "notification_preferences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    notifyDown: boolean("notify_down").notNull().default(true),
    notifyRecovery: boolean("notify_recovery").notNull().default(true),
    notifySslExpiry: boolean("notify_ssl_expiry").notNull().default(true),
    sslWarningDays: integer("ssl_warning_days").notNull().default(14),
    digest: digestEnum("digest").notNull().default("immediate"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("notification_preferences_user_id_idx").on(table.userId)],
);

/**
 * Subscription state. A free row is created for every new user.
 */
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    plan: planEnum("plan").notNull().default("free"),
    status: subscriptionStatusEnum("status").notNull().default("active"),
    currentPeriodStart: timestamp("current_period_start", { withTimezone: true }),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    provider: text("provider"),
    providerRef: text("provider_ref"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("subscriptions_user_id_idx").on(table.userId)],
);

/**
 * Daily usage aggregates used for plan enforcement and reporting.
 */
export const usageRecords = pgTable(
  "usage_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    subscriptionId: uuid("subscription_id").references(() => subscriptions.id, {
      onDelete: "set null",
    }),
    metric: usageMetricEnum("metric").notNull(),
    quantity: integer("quantity").notNull().default(0),
    recordedOn: date("recorded_on").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("usage_records_user_id_metric_recorded_on_idx").on(
      table.userId,
      table.metric,
      table.recordedOn,
    ),
  ],
);

/**
 * Append-only audit trail of sensitive actions.
 */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
    ipAddress: text("ip_address"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("audit_logs_user_id_created_at_idx").on(
      table.userId,
      table.createdAt.desc(),
    ),
    index("audit_logs_action_idx").on(table.action),
  ],
);

export const websitesRelations = relations(websites, ({ one, many }) => ({
  user: one(user, {
    fields: [websites.userId],
    references: [user.id],
  }),
  config: one(monitoringConfigs, {
    fields: [websites.id],
    references: [monitoringConfigs.websiteId],
  }),
  checks: many(monitoringChecks),
  incidents: many(incidents),
}));

export const monitoringConfigsRelations = relations(
  monitoringConfigs,
  ({ one }) => ({
    website: one(websites, {
      fields: [monitoringConfigs.websiteId],
      references: [websites.id],
    }),
  }),
);

export const monitoringChecksRelations = relations(
  monitoringChecks,
  ({ one }) => ({
    website: one(websites, {
      fields: [monitoringChecks.websiteId],
      references: [websites.id],
    }),
  }),
);

export const incidentsRelations = relations(incidents, ({ one, many }) => ({
  website: one(websites, {
    fields: [incidents.websiteId],
    references: [websites.id],
  }),
  notifications: many(notifications),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(user, {
    fields: [notifications.userId],
    references: [user.id],
  }),
  website: one(websites, {
    fields: [notifications.websiteId],
    references: [websites.id],
  }),
  incident: one(incidents, {
    fields: [notifications.incidentId],
    references: [incidents.id],
  }),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
  user: one(user, {
    fields: [subscriptions.userId],
    references: [user.id],
  }),
}));

export const notificationPreferencesRelations = relations(
  notificationPreferences,
  ({ one }) => ({
    user: one(user, {
      fields: [notificationPreferences.userId],
      references: [user.id],
    }),
  }),
);

export type Website = typeof websites.$inferSelect;
export type NewWebsite = typeof websites.$inferInsert;
export type MonitoringConfig = typeof monitoringConfigs.$inferSelect;
export type NewMonitoringConfig = typeof monitoringConfigs.$inferInsert;
export type MonitoringCheck = typeof monitoringChecks.$inferSelect;
export type NewMonitoringCheck = typeof monitoringChecks.$inferInsert;
export type Incident = typeof incidents.$inferSelect;
export type NewIncident = typeof incidents.$inferInsert;
export type Notification = typeof notifications.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;
export type NotificationPreference = typeof notificationPreferences.$inferSelect;
export type Subscription = typeof subscriptions.$inferSelect;
export type UsageRecord = typeof usageRecords.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
export type WebsiteStatus = (typeof websiteStatusEnum.enumValues)[number];
export type CheckResult = (typeof checkResultEnum.enumValues)[number];
export type ErrorClass = (typeof errorClassEnum.enumValues)[number];
export type NotificationType = (typeof notificationTypeEnum.enumValues)[number];
export type Plan = (typeof planEnum.enumValues)[number];
