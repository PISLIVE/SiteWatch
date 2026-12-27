# SiteWatch — Database

PostgreSQL, hosted on Neon in the free beta. All timestamps are stored in
UTC (`timestamptz`). Domain identifiers are `uuid` with a database-side
default (`gen_random_uuid()`); auth identifiers are `text`, because Better
Auth owns the `user` table.

**Implementation status:** the schema, migrations and RLS policies are
implemented (Phase 2). The Drizzle schema lives in
`src/lib/db/schema/index.ts`; the auth tables are generated into
`src/lib/db/schema/auth-schema.ts`. Migrations are in `drizzle/`.

---

## 1. ER diagram

```mermaid
erDiagram
    profiles        ||--|| subscriptions : "has plan"
    profiles        ||--o{ notification_preferences : "configures"
    profiles        ||--o{ websites : "owns"
    profiles        ||--o{ usage_records : "consumes"
    profiles        ||--o{ notifications : "receives"
    profiles        ||--o{ audit_logs : "acts"

    websites        ||--|| monitoring_configs : "configures"
    websites        ||--o{ monitoring_checks : "records"
    websites        ||--o{ incidents : "raises"
    websites        ||--o{ notifications : "triggers"

    subscriptions   ||--o{ usage_records : "aggregates"

    profiles {
        uuid id PK
        text email UK
        timestamptz created_at
        timestamptz updated_at
    }

    websites {
        uuid id PK
        uuid user_id FK
        text name
        text url
        text host
        text status
        int  consecutive_failures
        int  consecutive_successes
        timestamptz last_checked_at
        timestamptz last_status_change_at
        boolean monitoring_enabled
        timestamptz created_at
    }

    monitoring_configs {
        uuid id PK
        uuid website_id FK
        int  interval_seconds
        int  timeout_ms
        int  failure_threshold
        int  recovery_threshold
        int  expected_status_codes
        boolean follow_redirects
        timestamptz created_at
    }

    monitoring_checks {
        uuid id PK
        uuid website_id FK
        timestamptz checked_at
        int  http_status
        int  response_time_ms
        text error_class
        text result
        text ssl_valid_to
    }

    incidents {
        uuid id PK
        uuid website_id FK
        timestamptz started_at
        timestamptz resolved_at
        int  duration_seconds
        text status
        text cause
        int  failed_check_count
    }

    notifications {
        uuid id PK
        uuid user_id FK
        uuid website_id FK
        text type
        text dedupe_key UK
        text status
        int  attempts
        timestamptz sent_at
        timestamptz created_at
    }

    notification_preferences {
        uuid id PK
        uuid user_id FK
        boolean notify_down
        boolean notify_recovery
        boolean notify_ssl_expiry
        int  ssl_warning_days
    }

    subscriptions {
        uuid id PK
        uuid user_id FK
        text plan
        text status
        timestamptz current_period_end
    }

    usage_records {
        uuid id PK
        uuid user_id FK
        uuid subscription_id FK
        text metric
        int  quantity
        date  recorded_on
    }

    audit_logs {
        uuid id PK
        uuid user_id FK
        text action
        text entity_type
        uuid entity_id
        jsonb metadata
        timestamptz created_at
    }
```

---

## 2. Entity reference

### 2.1 `profiles`

Mirrors the auth provider's user record. Created by a trigger on signup so a
profile always exists.

| Column           | Type        | Notes                           |
| ---------------- | ----------- | ------------------------------- |
| `id`             | uuid        | PK, references `auth.users(id)` |
| `email`          | text        | unique, not null                |
| `display_name`   | text        | nullable                        |
| `email_verified` | boolean     | mirrors provider state          |
| `created_at`     | timestamptz | default now()                   |
| `updated_at`     | timestamptz | default now()                   |

### 2.2 `websites`

A monitored site owned by exactly one user.

| Column                      | Type        | Notes                                                          |
| --------------------------- | ----------- | -------------------------------------------------------------- |
| `id`                        | uuid        | PK                                                             |
| `user_id`                   | uuid        | FK → `profiles(id)`, not null, indexed                         |
| `name`                      | text        | user-facing label, 1–100 chars                                 |
| `url`                       | text        | normalised absolute URL (scheme + host + path)                 |
| `host`                      | text        | hostname, denormalised for grouping/indexing                   |
| `status`                    | text        | `operational` \| `degraded` \| `down` \| `unknown` \| `paused` |
| `monitoring_enabled`        | boolean     | default true                                                   |
| `consecutive_failures`      | int         | default 0                                                      |
| `consecutive_successes`     | int         | default 0                                                      |
| `last_checked_at`           | timestamptz | nullable                                                       |
| `last_status_change_at`     | timestamptz | nullable                                                       |
| `last_response_time_ms`     | int         | nullable                                                       |
| `last_http_status`          | int         | nullable                                                       |
| `last_error_class`          | text        | nullable                                                       |
| `created_at` / `updated_at` | timestamptz | defaults now()                                                 |

Constraint: `length(url) <= 2048`, `length(name) between 1 and 100`.

### 2.3 `monitoring_configs`

One row per website (1:1).

| Column                  | Type    | Default                     | Notes                                         |
| ----------------------- | ------- | --------------------------- | --------------------------------------------- |
| `id`                    | uuid    | gen_random_uuid()           | PK                                            |
| `website_id`            | uuid    | —                           | FK → `websites(id)` ON DELETE CASCADE, unique |
| `interval_seconds`      | int     | 300                         | ≥ 30, plan-capped                             |
| `timeout_ms`            | int     | 10000                       | 1000–30000                                    |
| `failure_threshold`     | int     | 3                           | consecutive failures to open an incident      |
| `recovery_threshold`    | int     | 2                           | consecutive successes to resolve              |
| `expected_status_codes` | int[]   | `{200,201,204,301,302,304}` | acceptable statuses                           |
| `follow_redirects`      | boolean | true                        | still subject to redirect validation          |
| `ssl_enabled`           | boolean | true                        | inspect TLS certificate                       |

### 2.4 `monitoring_checks`

Append-only history. High-volume table — retention applies.

| Column             | Type        | Notes                                                                                                                |
| ------------------ | ----------- | -------------------------------------------------------------------------------------------------------------------- |
| `id`               | uuid        | PK                                                                                                                   |
| `website_id`       | uuid        | FK → `websites(id)` ON DELETE CASCADE, indexed                                                                       |
| `checked_at`       | timestamptz | not null, indexed                                                                                                    |
| `http_status`      | int         | nullable (null on connection failure)                                                                                |
| `response_time_ms` | int         | nullable                                                                                                             |
| `error_class`      | text        | nullable: `dns_failure`, `timeout`, `connection_refused`, `tls_error`, `http_error`, `response_too_large`, `unknown` |
| `result`           | text        | `up` \| `degraded` \| `down`                                                                                         |
| `ssl_valid`        | boolean     | nullable                                                                                                             |
| `ssl_valid_to`     | timestamptz | nullable                                                                                                             |
| `ssl_issuer`       | text        | nullable                                                                                                             |

Index: `(website_id, checked_at DESC)`.

### 2.5 `incidents`

One open incident per website at a time.

| Column               | Type        | Notes                                          |
| -------------------- | ----------- | ---------------------------------------------- |
| `id`                 | uuid        | PK                                             |
| `website_id`         | uuid        | FK → `websites(id)` ON DELETE CASCADE, indexed |
| `status`             | text        | `open` \| `resolved`                           |
| `started_at`         | timestamptz | not null                                       |
| `resolved_at`        | timestamptz | nullable                                       |
| `duration_seconds`   | int         | nullable, computed on resolve                  |
| `cause`              | text        | nullable summary of the failure                |
| `failed_check_count` | int         | default 0                                      |
| `trigger_type`       | text        | `down` \| `ssl` \| `degraded`                  |

Partial unique index: one `open` incident per website —
`CREATE UNIQUE INDEX incidents_one_open_per_website ON incidents (website_id) WHERE status = 'open';`

### 2.6 `notifications`

Delivery log with de-duplication.

| Column        | Type        | Notes                                            |
| ------------- | ----------- | ------------------------------------------------ |
| `id`          | uuid        | PK                                               |
| `user_id`     | uuid        | FK → `profiles(id)`                              |
| `website_id`  | uuid        | FK → `websites(id) ON DELETE CASCADE, nullable   |
| `incident_id` | uuid        | FK → `incidents(id) ON DELETE SET NULL, nullable |
| `type`        | text        | `down` \| `recovery` \| `ssl_expiry`             |
| `dedupe_key`  | text        | unique — e.g. `down:<incident_id>`               |
| `status`      | text        | `pending` \| `sent` \| `failed`                  |
| `attempts`    | int         | default 0                                        |
| `last_error`  | text        | nullable, redacted                               |
| `sent_at`     | timestamptz | nullable                                         |
| `created_at`  | timestamptz | default now()                                    |

Unique index on `dedupe_key` guarantees no duplicate emails.

### 2.7 `notification_preferences`

One row per user.

| Column              | Type    | Default                     |
| ------------------- | ------- | --------------------------- |
| `id`                | uuid    | PK                          |
| `user_id`           | uuid    | FK → `profiles(id)`, unique |
| `notify_down`       | boolean | true                        |
| `notify_recovery`   | boolean | true                        |
| `notify_ssl_expiry` | boolean | true                        |
| `ssl_warning_days`  | int     | 14                          |
| `digest`            | text    | `none` \| `immediate`       |

### 2.8 `subscriptions`

Plan state. Free tier rows are created automatically on signup.

| Column                                        | Type        | Notes                                               |
| --------------------------------------------- | ----------- | --------------------------------------------------- |
| `id`                                          | uuid        | PK                                                  |
| `user_id`                                     | uuid        | FK → `profiles(id)`, unique                         |
| `plan`                                        | text        | `free` \| `pro` \| `agency`                         |
| `status`                                      | text        | `active` \| `trialing` \| `past_due` \| `canceled`  |
| `current_period_start` / `current_period_end` | timestamptz | nullable for free                                   |
| `provider`                                    | text        | nullable — reserved for the future billing provider |
| `provider_ref`                                | text        | nullable                                            |

### 2.9 `usage_records`

Daily usage aggregates for plan enforcement and reporting.

| Column            | Type | Notes                                            |
| ----------------- | ---- | ------------------------------------------------ |
| `id`              | uuid | PK                                               |
| `user_id`         | uuid | FK → `profiles(id)`                              |
| `subscription_id` | uuid | FK → `subscriptions(id)`, nullable               |
| `metric`          | text | `website_count` \| `check_count` \| `email_sent` |
| `quantity`        | int  | not null                                         |
| `recorded_on`     | date | not null                                         |

Unique index `(user_id, metric, recorded_on)`.

### 2.10 `audit_logs`

Append-only record of privileged actions.

| Column        | Type        | Notes                                                   |
| ------------- | ----------- | ------------------------------------------------------- |
| `id`          | uuid        | PK                                                      |
| `user_id`     | uuid        | FK → `profiles(id)`, nullable                           |
| `action`      | text        | e.g. `website.created`, `website.deleted`, `auth.login` |
| `entity_type` | text        | nullable                                                |
| `entity_id`   | uuid        | nullable                                                |
| `metadata`    | jsonb       | default `'{}'`, must not contain secrets                |
| `ip_address`  | inet        | nullable                                                |
| `created_at`  | timestamptz | default now()                                           |

---

## 3. RLS policy matrix

The runtime role `sitewatch_app` has **no** `BYPASSRLS`, so every statement it
issues is filtered by the policies below. The identity is the session GUC
`app.user_id`, read through `sitewatch.current_user_id()`; when no identity is
pinned the function returns `NULL` and every comparison fails closed.

| Table                      | Owner column / link                    | Policy            |
| -------------------------- | --------------------------------------- | ----------------- |
| `profiles`                 | `id` (= auth user id)                   | `for all` owner   |
| `websites`                 | `user_id`                               | `for all` owner   |
| `notification_preferences` | `user_id`                               | `for all` owner   |
| `subscriptions`            | `user_id`                               | `for all` owner   |
| `usage_records`            | `user_id`                               | `for all` owner   |
| `notifications`            | `user_id`                               | `for all` owner   |
| `audit_logs`               | `user_id`                               | `for all` owner   |
| `monitoring_configs`       | `website_id` → `websites.user_id`       | `for all` parent  |
| `monitoring_checks`        | `website_id` → `websites.user_id`       | `for all` parent  |
| `incidents`                | `website_id` → `websites.user_id`       | `for all` parent  |

Each policy is a single `for all` statement: `USING` gates reads and deletes,
`WITH CHECK` gates writes so a row can never be re-pointed at a different
owner.

Child-row policies use `EXISTS (SELECT 1 FROM websites w WHERE w.id = <child>.website_id AND w.user_id = sitewatch.current_user_id())`. The `websites` table has its own policy, so the sub-select is filtered by it too.

All tables also have `FORCE ROW LEVEL SECURITY`, so the table owner is
constrained as well. The monitoring worker connects as the owner role
(`neondb_owner`, which has `BYPASSRLS`) and is the only component that reads
across tenants.

---

## 4. Website write paths

Implemented in Phase 4 by `src/lib/db/queries/websites.ts`.

| Operation | Rows written | Notes |
| --- | --- | --- |
| Create | `websites`, `monitoring_configs`, `audit_logs` | One transaction. The website count is checked **inside** that transaction, so two concurrent requests cannot both pass the plan limit. |
| Update | `websites`, optionally `monitoring_configs`, `audit_logs` | A changed URL is re-validated by the URL policy before it is stored. |
| Toggle monitoring | `websites`, `audit_logs` | One transaction. |
| Delete | `websites` (cascade), `audit_logs` | The config, checks, incidents and notifications go with the website through `ON DELETE CASCADE`. |

Every write goes through `withUser()`, so the `app.user_id` GUC is pinned and
the RLS policies scope the statement even if a filter were forgotten. A
duplicate URL is caught by the unique index `websites_user_id_url_idx`
(Postgres `23505`) and reported as `conflict` — the index, not application
code, is the source of truth.

Audit actions written today: `website.created`, `website.updated`,
`website.monitoring_toggled`, `website.deleted`.

---

## 5. Migration strategy

- One file per change: `drizzle/NNNN_description.sql`.
- `drizzle/0000_*.sql` is generated by Drizzle Kit; `drizzle/0001_rls_policies.sql`
  is hand-written static SQL and must be reviewed carefully.
- Never edit an applied migration — add a new one.
- Migrations are forward-only; destructive changes are split into
  expand → backfill → contract.
- Each migration is idempotent where practical (`IF NOT EXISTS`).

## 6. Retention

| Data                | Retention                        | Enforcement        |
| ------------------- | -------------------------------- | ------------------ |
| `monitoring_checks` | 30 days (free) / 365 days (paid) | worker cleanup job |
| `incidents`         | 24 months                        | worker cleanup job |
| `notifications`     | 12 months                        | worker cleanup job |
| `audit_logs`        | 12 months                        | worker cleanup job |

Cleanup runs daily and deletes in batches to avoid long locks.

## 7. Query performance

- Index `monitoring_checks (website_id, checked_at DESC)` — the dashboard's
  hot path.
- Index `incidents (website_id, started_at DESC)` and the partial unique index
  on open incidents.
- Index `websites (user_id)`.
- Dashboard aggregations use bounded time windows, never full-table scans.
- When `monitoring_checks` exceeds ~10M rows, partition by month on
  `checked_at` (see `docs/SCALABILITY.md`).
