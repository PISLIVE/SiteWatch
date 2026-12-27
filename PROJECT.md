# SiteWatch — Project Overview

> **Know when your website needs attention.**

SiteWatch is a website health monitoring platform for website owners, small
businesses, freelance developers and web agencies. Users register a URL and
SiteWatch continuously checks availability, response time, SSL certificate
validity and incidents, then notifies them by email when something breaks.

## Status

| Item                                 | State       |
| ------------------------------------ | ----------- |
| Phase 1 — Foundation & documentation | Done        |
| Phase 2 — Database and authentication | Done — schema, RLS policies, auth pages, session handling, dashboard shell |
| Phases 3–12                          | Not started |

This document reflects the **planned** product. Sections explicitly marked
_Implemented_ describe shipped behaviour; everything else is design intent and
must not be reported as working until verified by tests.

## Goals

1. Make website health legible to non-technical owners.
2. Detect outages with high confidence (no false alarm noise).
3. Notify users fast, even when the dashboard is closed.
4. Stay at ₹0 in infrastructure cost during the free beta.
5. Never leak one customer's data to another.
6. Never let a monitored URL become an SSRF weapon.

## Non-goals (MVP)

- Browser performance / Core Web Vitals lab testing.
- Full-page scraping, link checking or SEO crawls.
- Public status pages, agencies workspaces, webhooks, mobile apps.
- Paid billing activation (architecture only).

## Features

### Authentication

Email/password sign-up, sign-in, sign-out, email verification, password
recovery, protected routes, server-verified sessions.

### Website management

Add, edit, pause and remove monitored websites. URLs are validated and
normalised before they are accepted. Monitoring intervals are plan-aware.

### Uptime monitoring

HTTP/HTTPS checks, status code capture, DNS failure detection, connect/read
timeouts, response-time measurement, bounded retries, failure confirmation,
recovery confirmation and a retained check history.

### Status classification

Each website resolves to exactly one state: `operational`, `degraded`, `down`,
`unknown` or `paused`. HTTP errors are classified by severity — a `404` is not
the same as a connection refused.

### SSL monitoring

Certificate issuer, subject, validity window, expiry countdown and expiry
warnings at a configurable threshold. Invalid or expiring certificates are
surfaced.

### Incident management

Incidents are opened only after the configured consecutive-failure threshold is
met, tracked until recovery, deduplicated, and reported with start time,
recovery time and duration.

### Notifications

Email notifications for confirmed outages, recoveries and SSL expiry warnings.
Per-user preferences, delivery status, retry with backoff and de-duplication.

### Dashboard

Totals by state, average response time, uptime percentage, SSL status, active
incidents, recent incident list and recent check activity. Responsive.

## Target audience

| Audience              | What they care about                        |
| --------------------- | ------------------------------------------- |
| Small business owners | "Is my site up? Did it go down at 2am?"     |
| Freelance developers  | Response time, incident history, SSL expiry |
| Web agencies          | Many client sites, one dashboard            |
| Bloggers / creators   | Availability and fast recovery notices      |
| Site administrators   | Status codes, cert expiry, incident detail  |

## Business model

Freemium-ready architecture; payments are **not** activated during the initial
phase. Plan limits live in a single configuration module and are enforced
server-side.

| Plan   | Websites  | Interval | History  | Notifications          |
| ------ | --------- | -------- | -------- | ---------------------- |
| FREE   | 5         | 5 min    | 30 days  | Email                  |
| PRO    | 50        | 1 min    | 365 days | Email + advanced       |
| AGENCY | unlimited | 30 s     | 365 days | Advanced + client mgmt |

## Technology stack

- **Frontend** — Next.js (App Router), TypeScript strict, React, Tailwind CSS,
  shadcn/ui, Lucide icons.
- **Backend** — Next.js server components, route handlers and server actions;
  shared business-logic modules under `src/lib`.
- **Database** — PostgreSQL (Neon hosted), Row Level Security on all
  user-owned tables, enforced by Postgres itself.
- **ORM** — Drizzle ORM with versioned SQL migrations.
- **Auth** — Better Auth (email/password, email verification, recovery),
  sessions in HttpOnly cookies.
- **Monitoring engine** — standalone TypeScript worker process, independent of
  the web app, with a scheduler abstraction.
- **Email** — Resend, behind an `EmailProvider` interface.
- **Testing** — Vitest (unit + integration), Playwright (E2E).
- **Deployment** — local first; Vercel for the web app, separately hosted
  worker for monitoring (Vercel functions are not guaranteed to run
  continuously).

## Repository layout

```
src/
  app/            routes (marketing, auth, app, api)
  components/     ui/ (shadcn), auth/, app/, dashboard/, marketing/, websites/
  lib/            db, monitoring, notifications, scheduler, security, validation
  workers/        monitoring worker entrypoint
drizzle/          versioned SQL migrations (generated + custom RLS)
docs/             architecture, database, api, monitoring, deployment, testing
tests/            unit, integration, e2e
```

## Roadmap

See `docs/ARCHITECTURE.md` for phase completion criteria and sequencing.

## Documentation map

| File                        | Purpose                                         |
| --------------------------- | ----------------------------------------------- |
| `AGENTS.md`                 | Rules for AI coding agents working in this repo |
| `SECURITY.md`               | Threat model, SSRF policy, security checklist   |
| `README.md`                 | Install, run, test, deploy                      |
| `docs/ARCHITECTURE.md`      | System design, module boundaries, roadmap       |
| `docs/DATABASE.md`          | Schema, ER diagram, RLS, retention              |
| `docs/API.md`               | REST endpoints, auth, errors, rate limits       |
| `docs/MONITORING_ENGINE.md` | Checker, classifier, incident lifecycle         |
| `docs/DEPLOYMENT.md`        | Environments, worker hosting, ops runbook       |
| `docs/TESTING.md`           | Test strategy and matrix                        |
| `docs/SCALABILITY.md`       | Scaling path and bottlenecks                    |
| `docs/CONTRIBUTING.md`      | Branching, commits, review checklist            |
| `CHANGELOG.md`              | Version history                                 |
