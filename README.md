# SiteWatch

> **Know when your website needs attention.**

SiteWatch is a website health monitoring platform. Add a URL and SiteWatch
continuously checks availability, response time, SSL certificate validity and
incidents — then emails you when something breaks, whether or not your browser
is open.

Built as a production-minded micro-SaaS with a zero-infrastructure budget for
the free beta.

---

## Features

- **Website management** — add, edit, pause and remove monitored sites.
- **Uptime monitoring** — HTTP/HTTPS checks with status codes, DNS failure
  detection, timeouts and response-time measurement.
- **Clear status** — `operational`, `degraded`, `down`, `unknown`, `paused`.
- **SSL monitoring** — issuer, validity window, expiry countdown and warnings.
- **Incident management** — incidents open only after confirmed failures, close
  on confirmed recovery, with start time, recovery time and duration.
- **Email notifications** — outage, recovery and SSL expiry alerts with
  per-user preferences, retries and de-duplication.
- **Dashboard** — uptime percentage, average response time, active incidents,
  recent checks.

## Stack

| Layer     | Choice                                                 |
| --------- | ------------------------------------------------------ |
| Framework | Next.js 16 (App Router), React 19, TypeScript strict   |
| UI        | Tailwind CSS v4, shadcn/ui, Lucide icons               |
| Database  | PostgreSQL (Neon) with Row Level Security               |
| Auth      | Better Auth (email/password, verification, recovery)   |
| Worker    | Standalone TypeScript monitoring worker                |
| Email     | Resend (behind an `EmailProvider` interface)           |
| Tests     | Vitest (unit/integration), Playwright (E2E)            |

## Requirements

- Node.js 20+ (or Bun 1.x)
- A Neon project (free tier is sufficient) with two database roles — see below
- A Resend account (free tier is sufficient) — optional in development
- Docker — optional, for a local Postgres when not using Neon

## Installation

```bash
bun install
cp .env.example .env.local
# fill in .env.local — see "Environment setup" below
```

## Environment setup

| Variable                                       | Required    | Purpose                                                |
| ---------------------------------------------- | ----------- | ------------------------------------------------------ |
| `DATABASE_URL`                                 | yes         | Runtime Postgres URL — role must **not** have BYPASSRLS |
| `DATABASE_ADMIN_URL`                           | DDL only    | Privileged URL for migrations and the worker            |
| `DATABASE_POOL_MAX`                            | no          | Runtime pool size (default `10`)                       |
| `BETTER_AUTH_SECRET`                           | yes         | Signs sessions and verification tokens                 |
| `BETTER_AUTH_URL`                              | production  | Public origin; derived from the request in development  |
| `APP_URL`                                      | yes         | Public origin, used for auth redirects and email links |
| `AUTH_EMAIL_LOG_FILE`                          | no          | Extra file sink for verification / reset emails         |
| `INTERNAL_API_SECRET`                          | yes         | Signs internal worker/webapp callbacks                 |
| `RESEND_API_KEY`                               | production  | Resend API key                                         |
| `EMAIL_FROM`                                   | production  | Verified sender address                                |
| `EMAIL_DISABLED`                               | no          | Set `true` to log emails instead of sending them        |
| `MONITOR_TICK_SECONDS`                         | no          | Worker poll interval (default `30`)                    |
| `DEFAULT_CHECK_INTERVAL_SECONDS`               | no          | Fallback check interval (default `300`)                |
| `FAILURE_CONFIRMATION_THRESHOLD`               | no          | Failures needed to open an incident (default `3`)      |
| `RECOVERY_CONFIRMATION_THRESHOLD`              | no          | Successes needed to resolve (default `2`)              |
| `SSL_EXPIRY_WARNING_DAYS`                      | no          | Cert expiry warning window (default `14`)              |
| `MONITOR_MAX_CONCURRENCY`                      | no          | Max simultaneous checks (default `10`)                 |
| `MAX_RESPONSE_BYTES`                           | no          | Max bytes read per check (default `262144`)            |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_SECONDS` | no          | API rate limiting                                      |

Full list with defaults and descriptions: [`.env.example`](./.env.example).

### Two database roles

Row Level Security only protects data if the connecting role **cannot bypass
it**. SiteWatch therefore uses two Postgres roles:

| Role              | Used by                                    | `BYPASSRLS` |
| ----------------- | ------------------------------------------ | ----------- |
| `sitewatch_app`   | the web app (`DATABASE_URL`)                | **no**      |
| project owner     | migrations, DDL and the monitoring worker  | yes         |

Create the runtime role once per database (run as the project owner):

```sql
CREATE ROLE sitewatch_app LOGIN PASSWORD '…'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT USAGE ON SCHEMA public, sitewatch TO sitewatch_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public, sitewatch
  TO sitewatch_app;
```

The web app sets `app.user_id` per transaction (`src/lib/db/index.ts`), and
every RLS policy is written against that setting. See
[docs/DATABASE.md](./docs/DATABASE.md).

## Running the application

```bash
# web app — http://localhost:4000
bun run dev --port 4000

# monitoring worker (separate always-on process)
bun run worker          # one long-running scheduler loop
bun run worker:smoke    # one throwaway cycle against a real host, then cleanup
```

The worker is a standalone process, never a page-load trigger. It needs both
`DATABASE_URL` and `DATABASE_ADMIN_URL`. See `docs/MONITORING_ENGINE.md`.

## Database setup

Migrations live in `drizzle/` and are applied in filename order.

- `drizzle/0000_greedy_kabuki.sql` — generated by Drizzle Kit from the
  TypeScript schema.
- `drizzle/0001_rls_policies.sql` — **hand-written** static SQL: schema,
  `current_user_id()`, `ENABLE`/`FORCE ROW LEVEL SECURITY`, ownership policies
  and least-privilege grants.

```bash
bun run db:generate   # generate a new migration from the schema
bun run db:migrate    # apply pending migrations (uses DATABASE_ADMIN_URL)
bun run db:studio     # browse the database
```

> Applying migrations to a production database is an irreversible action —
> confirm before running.

## Testing

```bash
bun run test             # unit tests (Vitest)
bun run test:integration # integration tests (real Postgres, needs DATABASE_URL)
bun run test:coverage    # coverage report
bun run typecheck
bun run lint
```

See `docs/TESTING.md` for the full strategy and matrix.

## Deployment overview

| Component | Free beta                           | Production                                |
| --------- | ----------------------------------- | ----------------------------------------- |
| Web app   | Vercel free tier                    | Vercel / container platform               |
| Database  | Neon free tier                      | Managed Postgres w/ pooling               |
| Worker    | Any always-on host or local machine | Dedicated worker hosts (horizontal scale) |
| Email     | Resend free tier                    | Resend / SES                              |

> Vercel serverless functions are **not** guaranteed to run continuously, so
> the monitoring worker must not be deployed as a Vercel cron-only function.
> See `docs/DEPLOYMENT.md`.

## Project layout

```
src/app         routes: marketing (landing, features, pricing), auth, app (dashboard, websites), api
src/components  shadcn ui/ + product components
src/lib         db, api, monitoring, notifications, scheduler, security, validation
src/workers     monitoring worker entrypoint (`bun run worker`)
drizzle/        SQL migrations (generated + hand-written RLS)
docs/           technical documentation
tests/          unit, integration, e2e
```

## Documentation

| Document                                                 | Contents                                          |
| -------------------------------------------------------- | ------------------------------------------------- |
| [PROJECT.md](./PROJECT.md)                               | Product overview, goals, audience, business model |
| [AGENTS.md](./AGENTS.md)                                 | Rules for AI coding agents in this repo           |
| [SECURITY.md](./SECURITY.md)                             | Threat model, SSRF policy, security checklist     |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)           | Module design, phases, completion criteria        |
| [docs/DATABASE.md](./docs/DATABASE.md)                   | Schema, ER diagram, RLS policies, retention       |
| [docs/API.md](./docs/API.md)                             | REST endpoints, errors, rate limits               |
| [docs/MONITORING_ENGINE.md](./docs/MONITORING_ENGINE.md) | Checker, classifier, incident lifecycle           |
| [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)               | Environments, worker hosting, runbook             |
| [docs/TESTING.md](./docs/TESTING.md)                     | Test strategy and matrix                          |
| [docs/SCALABILITY.md](./docs/SCALABILITY.md)             | Scaling path and bottlenecks                      |
| [docs/CONTRIBUTING.md](./docs/CONTRIBUTING.md)           | Branching, commits, review checklist              |
| [CHANGELOG.md](./CHANGELOG.md)                           | Version history                                   |

## License

Proprietary — all rights reserved.

## Status

Phase 1 (foundation and documentation), Phase 2 (database, schema, RLS and
authentication), Phase 3 (marketing pages and app shell), Phase 4
(website management), Phase 5 (monitoring engine and worker), Phase 6
(uptime and SSL monitoring) and Phase 7 (incident management) are complete.
Feature implementation status is tracked in `CHANGELOG.md` and
`docs/ARCHITECTURE.md`.
