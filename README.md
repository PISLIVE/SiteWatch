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
| Database  | PostgreSQL (Supabase) with Row Level Security          |
| Auth      | Supabase Auth (email/password, verification, recovery) |
| Worker    | Standalone TypeScript monitoring worker                |
| Email     | Resend (behind an `EmailProvider` interface)           |
| Tests     | Vitest (unit/integration), Playwright (E2E)            |

## Requirements

- Node.js 20+ (or Bun 1.x)
- A Supabase project (free tier is sufficient)
- A Resend account (free tier is sufficient) — optional in development
- Docker — optional, for a local Postgres when not using Supabase

## Installation

```bash
bun install
cp .env.example .env.local
# fill in .env.local — see "Environment setup" below
```

## Environment setup

| Variable                                       | Required    | Purpose                                                |
| ---------------------------------------------- | ----------- | ------------------------------------------------------ |
| `NEXT_PUBLIC_SUPABASE_URL`                     | yes         | Supabase project URL                                   |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`                | yes         | Publishable key (RLS-protected)                        |
| `SUPABASE_SERVICE_ROLE_KEY`                    | worker only | Privileged key — never exposed to the browser          |
| `APP_URL`                                      | yes         | Public origin, used for auth redirects and email links |
| `INTERNAL_API_SECRET`                          | yes         | Signs internal worker/webapp callbacks                 |
| `RESEND_API_KEY`                               | production  | Resend API key                                         |
| `EMAIL_FROM`                                   | production  | Verified sender address                                |
| `MONITOR_TICK_SECONDS`                         | no          | Worker poll interval (default `30`)                    |
| `FAILURE_CONFIRMATION_THRESHOLD`               | no          | Failures needed to open an incident (default `3`)      |
| `RECOVERY_CONFIRMATION_THRESHOLD`              | no          | Successes needed to resolve (default `2`)              |
| `SSL_EXPIRY_WARNING_DAYS`                      | no          | Cert expiry warning window (default `14`)              |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_SECONDS` | no          | API rate limiting                                      |

Full list with defaults and descriptions: [`.env.example`](./.env.example).

## Running the application

```bash
# web app — http://localhost:4000
bun run dev --port 4000

# monitoring worker (separate process)
bun run worker
```

The web app and the worker are independent: the worker keeps monitoring when
no dashboard is open.

## Database setup

Migrations live in `supabase/migrations/` and are applied in filename order.
For a hosted Supabase project, run them via the Supabase CLI or SQL editor:

```bash
supabase link --project-ref <ref>
supabase db push
```

> Applying migrations to a production project is an irreversible action —
> confirm before running.

## Testing

```bash
bun run test            # unit tests (Vitest)
bun run test:integration # integration tests
bun run test:e2e        # end-to-end tests (Playwright)
bun run typecheck
bun run lint
```

See `docs/TESTING.md` for the full strategy and matrix.

## Deployment overview

| Component | Free beta                           | Production                                |
| --------- | ----------------------------------- | ----------------------------------------- |
| Web app   | Vercel free tier                    | Vercel / container platform               |
| Database  | Supabase free tier                  | Managed Postgres w/ pooling               |
| Worker    | Any always-on host or local machine | Dedicated worker hosts (horizontal scale) |
| Email     | Resend free tier                    | Resend / SES                              |

> Vercel serverless functions are **not** guaranteed to run continuously, so
> the monitoring worker must not be deployed as a Vercel cron-only function.
> See `docs/DEPLOYMENT.md`.

## Project layout

```
src/app         routes: marketing, auth, app (dashboard), api
src/components  shadcn ui/ + product components
src/lib         db, monitoring, notifications, scheduler, security, validation
src/workers     monitoring worker entrypoint
supabase/       SQL migrations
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

Phase 1 (foundation and documentation) in progress. Feature implementation
status is tracked in `CHANGELOG.md` and `docs/ARCHITECTURE.md`.
