# SiteWatch — Architecture

## 1. Principles

1. **Monitoring is not a request.** Checks happen in a worker process. A page
   load never triggers a check.
2. **Two trust levels.** The web app runs as the _user_ (RLS applies). The
   worker runs as the _system_ (owner role, `BYPASSRLS`). Business logic is
   shared; the data access layer is not.
3. **Everything user-supplied is hostile.** URLs, emails, names and payloads
   are validated at the boundary with Zod and, for URLs, re-validated at
   connection time.
4. **Provider-specific code sits behind interfaces.** `EmailProvider`,
   `Scheduler`, `CheckRunner`, `Database`. Swapping Neon for any other
   Resend for SES, touches one adapter.
5. **Idempotent jobs.** A check can run twice without corrupting state;
   incidents cannot be duplicated.
6. **Honest state.** The product distinguishes `down` from `unknown` (missed
   check) from `degraded`. We never fabricate uptime data.

## 2. Component diagram

```
┌───────────────────────┐        ┌──────────────────────────────┐
│  Web application      │        │  Monitoring worker           │
│  (Next.js, Vercel)    │        │  (Node process, always-on)    │
│                       │        │                              │
│  Marketing pages      │        │  Scheduler ──► Job queue     │
│  Auth pages           │        │      │                       │
│  Dashboard (RSC)      │        │      ▼                       │
│  API route handlers   │        │  CheckRunner                 │
│  Data Access Layer    │        │    ├─ HttpChecker (safe-fetch)│
│    └─ user-scoped DB  │        │    └─ SslChecker              │
└───────────┬───────────┘        │      │                       │
            │                    │      ▼                       │
            │                    │  Classifier ──► Incidents   │
            │                    │      │                       │
            │                    │      ▼                       │
            │                    │  NotificationService         │
            │                    └──────────┬───────────────────┘
            │                               │
            │  ┌────────────────────────────┴───────────────┐
            └─►│  PostgreSQL (Neon)  +  Postgres RLS       │
               │  profiles, websites, monitoring_*, incidents,│
               │  notifications, subscriptions, audit_logs    │
               └─────────────┬──────────────────────────────┘
                             │
                    ┌────────┴────────┐
                    │  Resend (email) │
                    └─────────────────┘
```

## 3. Module boundaries

| Module            | Location                | Responsibility                         | May import                            |
| ----------------- | ----------------------- | -------------------------------------- | ------------------------------------- |
| UI primitives     | `src/components/ui`     | shadcn components                      | react, ui utils                       |
| Product UI        | `src/components/**`     | Screens and widgets                    | ui, `src/lib/validation` (types only) |
| Data Access Layer | `src/lib/db`            | Queries + ownership scoping            | `drizzle-orm`, `pg`, server-only      |
| Validation        | `src/lib/validation`    | Zod schemas                            | zod                                   |
| Security          | `src/lib/security`      | SSRF-safe fetch, IP checks, rate limit | node built-ins                        |
| Monitoring        | `src/lib/monitoring`    | Check, classify, incident lifecycle    | security, db (system)                 |
| Notifications     | `src/lib/notifications` | Templates + provider adapter           | provider interface only               |
| Scheduler         | `src/lib/scheduler`     | Job scheduling abstraction             | monitoring                            |
| Worker            | `src/workers`           | Process entrypoint, wiring             | scheduler, monitoring, notifications  |

**Dependency rule:** the worker may import from `src/lib/monitoring`; the web
app may import from `src/lib/monitoring` **only** for read-only display
helpers. Neither may import the other's entrypoint.

## 4. Folder structure (target)

```
src/
  app/
    (marketing)/
      layout.tsx  page.tsx  features/page.tsx  pricing/page.tsx
    (auth)/
      login/page.tsx  signup/page.tsx  forgot-password/page.tsx
      reset-password/page.tsx  verify/page.tsx
    (app)/
      layout.tsx  dashboard/page.tsx
      websites/page.tsx  websites/[id]/page.tsx
      incidents/page.tsx  settings/page.tsx
      settings/notifications/page.tsx
    api/
      websites/route.ts
      websites/[id]/route.ts
      websites/[id]/toggle/route.ts
      incidents/route.ts
      notifications/route.ts
      me/route.ts
  components/
    ui/            (shadcn — existing)
    marketing/    site-chrome (shared header and footer)
    app/          app-shell (sidebar + header), account-menu, refresh-button
    dashboard/    stat-card
    incidents/    incident-list
    websites/     add-website-form  edit-website-form  website-actions
                  response-time-chart  uptime-summary  ssl-status-card
                  recent-checks-table
  lib/
    db/           client.ts  admin.ts  queries/  repositories/
                  queries/monitoring.ts (worker-only, admin client)
                  queries/monitoring-history.ts (user-scoped reads)
                  queries/incidents.ts (user-scoped reads)
    monitoring/   types.ts  classifier.ts  http-checker.ts  ssl-checker.ts
                  scheduler.ts  job-runner.ts  pipeline.ts  history.ts
                  incidents.ts
    notifications/ provider.ts  resend-provider.ts  templates/  service.ts
    security/     safe-fetch.ts  ip-guard.ts  url-policy.ts  rate-limit.ts
    validation/   website.ts  auth.ts  api.ts
    api/          responses.ts  handlers.ts
    plans.ts      plan limits (single source of truth)
    plan-limits.ts  plan resolution + server-side limit enforcement
    pricing.ts    pricing view model (presentation only, reads plans.ts)
    errors.ts     shared domain errors
  workers/
    index.ts      worker entrypoint (run as `bun run worker`)
  scripts/
    server-only-shim.ts  Bun preload that neutralises `server-only` for the worker
drizzle/*.sql   versioned SQL migrations (generated + hand-written RLS)
tests/
  unit/  integration/  e2e/
docs/
```

## 5. Request flow (read path)

1. Browser → Next.js server component.
2. Component calls a function in the Data Access Layer (`src/lib/db/queries`).
3. DAL obtains the session via `cookies()` (async in Next 16) and resolves the
   current user.
4. DAL queries with the **user-scoped** client → RLS enforces ownership even
   if the query forgot the `user_id` filter.
5. DAL maps rows into a DTO — only fields the UI needs. Raw rows never reach
   the client.

## 6. Request flow (write path)

1. Client submits a form to a Server Action or a route handler.
2. Zod schema validates the payload (boundary validation).
3. Session resolved; ownership verified.
4. Plan limits checked server-side.
5. Mutate via the user-scoped client.
6. Audit log written.
7. `revalidatePath` for affected routes.

## 7. Monitoring flow

See `docs/MONITORING_ENGINE.md`. Summary:

```
scheduler ticks → selects due websites (interval-aware, bounded batch)
   → CheckRunner per website (bounded concurrency, per-host serialisation)
       → HttpChecker via safe-fetch → { status, responseTimeMs, errorClass }
       → SslChecker (TLS socket, cert parse)
   → Classifier → website status + consecutive counters
   → IncidentService → open/resolve incidents (threshold + dedupe)
   → NotificationService → enqueue + deliver emails (dedupe by key)
   → persist monitoring_checks, update websites, record notifications
```

## 8. Security architecture

Authoritative rules live in `SECURITY.md`. Implementation points:

- `src/lib/security/ip-guard.ts` — IP range classification, numeric encoding
  normalisation.
- `src/lib/security/url-policy.ts` — the URL allow-list applied to every
  user-supplied URL before it is stored (scheme, credentials, port, blocked
  host, normalisation).
- `src/lib/security/safe-fetch.ts` — the single outbound HTTP door.
- `src/lib/security/rate-limit.ts` — in-memory limiter (single instance) with a
  documented path to Redis.
- `proxy.ts` — optimistic redirect only.
- `src/lib/db/index.ts` — `adminDb` (privileged, `import "server-only"`), only
  imported by the worker and by migration tooling.

### Write path

Website writes go through the REST handlers in `src/app/api/websites`:

1. `requireApiUser()` reads the session; no session → `401`.
2. `readJsonBody()` enforces the 64 KiB limit and validates with Zod.
3. The data access layer applies the URL policy, resolves the user's plan and
   checks the plan limits.
4. The row is written through `withUser()` — the user-scoped client, so RLS
   scopes the write even if a filter were forgotten.
5. An audit row is written in the same transaction.
6. The handler maps the domain error onto the documented error codes.

## 9. Roadmap

Each phase lists completion criteria. A phase is done only when the criteria
are met **and** the verification commands have been executed successfully.

### Phase 1 — Foundation and documentation

- ✅ Root docs (`PROJECT.md`, `AGENTS.md`, `SECURITY.md`, `README.md`,
  `.env.example`, `CHANGELOG.md`).
- ✅ `docs/` technical documentation set.
- ✅ `lint`, `typecheck`, `test`, `test:integration`, `test:coverage` scripts in
  `package.json`.
- ⬜ Review and approval of this documentation set.

### Phase 2 — Database and authentication — ✅ Done

- ✅ Drizzle schema for the ten domain entities + the four Better Auth tables,
  with indexes and unique constraints.
- ✅ Migrations in `drizzle/`: a generated migration plus a hand-written
  `0001_rls_policies.sql` (schema, `current_user_id()`, `ENABLE`/`FORCE` RLS,
  ownership policies, least-privilege grants).
- ✅ Data access layer with three clients: runtime (`DATABASE_URL`, no
  BYPASSRLS), privileged admin (DDL/worker), and `withUser()` which sets the
  `app.user_id` GUC per transaction.
- ✅ Auth pages: sign-up, sign-in, sign-out, email verification, forgot/reset
  password.
- ✅ Protected route group + server-side session helper (`requireUser()`).
- ✅ Integration tests: auth flow (5) and RLS isolation (14).

### Phase 3 — Landing page and dashboard shell — ✅ Done

- ✅ Marketing route group `(marketing)` with a shared header and footer:
  landing page, `/features`, `/pricing`.
- ✅ Pricing page is generated from `src/lib/plans.ts` through
  `src/lib/pricing.ts`, so the page can never drift from the enforced limits.
  Paid tiers are shown as planned; no price is invented for them.
- ✅ App shell: collapsible shadcn sidebar with active-route state, sticky
  header, account menu and sign-out.
- ✅ Dashboard skeleton rendering real (empty) data from the database.
- ✅ Loading skeleton (`(app)/loading.tsx`), error boundary
  (`(app)/error.tsx`) with a retry action, and 404 pages for both the app and
  marketing groups.
- ✅ In-place refresh control on the dashboard and websites list, with its own
  in-progress state.
- ✅ Unit tests for the pricing view model (13).

### Phase 4 — Website management — ✅ Done

- ✅ `websites` + `monitoring_configs` write paths with Zod validation
  (`src/lib/validation/website.ts`) behind REST route handlers.
- ✅ SSRF-safe URL policy (`src/lib/security/url-policy.ts` +
  `src/lib/security/ip-guard.ts`) applied to every user-supplied URL, on
  create and on update.
- ✅ Plan limits enforced server-side (`src/lib/plan-limits.ts`), with the
  website count checked **inside** the write transaction so concurrent
  requests cannot both pass the limit.
- ✅ Website list page (`/websites`), add page (`/websites/new`) and detail
  page (`/websites/[id]`) with monitoring toggle and confirmed delete.
- ✅ Audit logging for create, update, toggle and delete
  (`website.created`, `website.updated`, `website.monitoring_toggled`,
  `website.deleted`).
- ✅ Tests: unit 29 (validation 19, plan limits 10, plus the SSRF suites from
  earlier phases) and integration 13 for website management, including
  cross-user isolation, the plan limit, duplicate URLs and the audit trail.

### Phase 5 — Monitoring engine

- ✅ Scheduler abstraction + interval scheduler.
- ✅ Worker entrypoint with bounded concurrency.
- ✅ `safe-fetch` + `ip-guard` with full SSRF unit test matrix.
- ✅ HttpChecker, SslChecker, Classifier.
- ✅ `monitoring_checks` persistence.

### Phase 6 — Uptime and SSL monitoring

- ✅ Response-time history queries and charts.
- ✅ SSL validity, issuer, expiry countdown in the UI.
- ✅ Expiry warning scheduling.

### Phase 7 — Incident management

- ✅ Incident open/resolve with confirmation thresholds.
- ✅ Deduplication, incident history page.
- ✅ Active incident banners.

### Phase 8 — Email notifications

- ⬜ `EmailProvider` + Resend adapter.
- ⬜ Templates: outage, recovery, SSL expiry.
- ⬜ Preferences, retry with backoff, delivery status, dedupe keys.

### Phase 9 — Security and reliability testing

- ⬜ Security test matrix from `SECURITY.md` §10 executed.
- ⬜ Rate limiting, request size limits, security headers.
- ⬜ E2E suite for the core journeys.

### Phase 10 — Free beta deployment

- ⬜ Neon free-tier project, Resend domain verified.
- ⬜ Web app on Vercel, worker on an always-on free host.
- ⬜ Monitoring of the monitor (worker heartbeat).

### Phase 11 — Production preparation

- ⬜ Pooling, backups, alerting, structured log shipping.
- ⬜ Legal pages, privacy policy, terms.
- ⬜ Payment provider integration behind a `BillingProvider` interface.

### Phase 12 — Scalability and premium features

- ⬜ Queue-backed scheduler (Redis/BullMQ) behind the existing interface.
- ⬜ Public status pages, webhooks, agency workspaces, API keys.

## 10. Architectural risks

| Risk                                                                  | Impact                                    | Mitigation                                                                                                            |
| --------------------------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Free-tier hosting has no guaranteed continuous execution              | Monitoring gaps                           | Worker on an always-on host; heartbeat + gap detection                                                                |
| SSRF via the monitoring engine                                        | Internal network access, credential theft | `safe-fetch` as the single door, resolve-then-pin, full test matrix                                                   |
| RLS misconfiguration                                                  | Cross-tenant leak                         | RLS test per data-access function; policies reviewed in `docs/DATABASE.md`                                            |
| Incident flapping                                                     | Alert fatigue, distrust                   | Confirmation thresholds, hysteresis, dedupe keys                                                                      |
| `monitoring_checks` table growth                                      | Slow queries, storage                     | Retention job, index on `(website_id, checked_at desc)`                                                               |
| Rate limiter in process memory                                        | Ineffective across instances              | Documented Redis migration in `docs/SCALABILITY.md`                                                                   |
| Provider lock-in (Neon + Drizzle + Better Auth)                         | Rework                                    | Keep provider-specific code behind the Data Access Layer and `EmailProvider` interfaces so the choice stays swappable |
| Monolith coupling to monitoring                                       | Cannot scale workers independently        | Worker is a separate entrypoint with no Next.js runtime dependency                                                    |
