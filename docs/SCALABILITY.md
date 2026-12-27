# SiteWatch — Scalability

SiteWatch is built for gradual growth. The rule is: **do not optimise a
bottleneck you have not measured.** This document records what will break
first, at what scale, and what the migration path looks like.

## 1. Current shape

- Monorepo, single deployable web app + a separate worker process.
- Stateless web app (no sticky sessions required).
- PostgreSQL (Neon) with RLS enforced by Postgres.
- In-process scheduler with a bounded worker loop.
- No Redis, no queue, no cache — all three are avoided at current scale.

## 2. Growth stages

### Stage 1 — Beta (0–500 users, ≤ 2 500 websites)

| Concern       | Setup                                   |
| ------------- | --------------------------------------- |
| Web app       | 1 Vercel instance                       |
| Worker        | 1 process, `MONITOR_MAX_CONCURRENCY=10` |
| Checks/minute | ~17 (2 500 sites × 5 min)               |
| Database      | Neon free tier, daily backups            |
| Rate limiting | In-memory (single web instance)         |

Risks: none blocking. Retention job keeps `monitoring_checks` small.

### Stage 2 — Early growth (500–5 000 users, ≤ 25 000 websites)

| Concern             | Change                                                              |
| ------------------- | ------------------------------------------------------------------- |
| Checks/minute       | ~85                                                                 |
| Worker              | 2–4 processes, partitioned by website hash to avoid double-checking |
| Database            | Move off the free tier; enable the pooler                           |
| Rate limiting       | Redis (shared counters) — replaces the in-memory limiter            |
| `monitoring_checks` | Retention job becomes daily batch deletes                           |

**Partitioning workers:** split the website set deterministically (e.g.
`hash(website_id) % N`) so two workers never check the same site. The claim
query then becomes `WHERE hash(id) % N = <shard>`.

### Stage 3 — Scale (5 000–50 000 users, ≤ 250 000 websites)

| Concern       | Change                                                                         |
| ------------- | ------------------------------------------------------------------------------ |
| Checks/minute | ~850                                                                           |
| Worker        | Queue-backed (Redis + BullMQ) or a managed queue                               |
| Database      | Read replica for dashboard reads; partitioning of `monitoring_checks` by month |
| Email         | Batch sending, per-user digest option                                          |
| Caching       | Redis cache for dashboard aggregates (60 s TTL)                                |
| API           | Public API keys + rate-limit tiers                                             |

### Stage 4 — Large scale (50 000+ users)

- Multi-region monitoring workers, results tagged by region.
- Time-series store for response-time data (TimescaleDB / ClickHouse).
- Kubernetes or a container platform with autoscaling workers.
- Per-tenant isolation (schema-per-tenant or database-per-tenant) for agency
  workspaces.

## 3. Bottlenecks and their limits

| Resource                  | Limit reached at                | Symptom                            | Fix                                     |
| ------------------------- | ------------------------------- | ---------------------------------- | --------------------------------------- |
| `monitoring_checks` rows  | ~10M                            | Slow dashboard aggregations        | Monthly partitions, retention, rollups  |
| Worker concurrency        | ~1 000 checks/min per process   | Checks queue up, intervals slip    | More processes, then a queue            |
| Neon connection limit     | ~100 concurrent on the free plan | Pooler errors                      | Connection pooling, short-lived queries |
| In-memory rate limiter    | 1 web instance                  | Limits reset on deploy, not shared | Redis                                   |
| Dashboard aggregate query | 10k checks/user without indexes | p95 latency > 1 s                  | Cached rollups table                    |
| Email send rate           | Resend free tier (~100/day)     | Free beta users exceed quota       | Digest mode, upgrade, own SMTP          |
| Storage for check rows    | 1 GB free tier                  | Write failures                     | Retention job + paid tier               |

## 4. Queue migration path

The `Scheduler` interface is the seam:

```ts
export interface Scheduler {
  start(): Promise<void>
  stop(): Promise<void>
  now(): Date
}
```

`IntervalScheduler` polls the database for due websites. A future
`QueueScheduler` would:

1. Enqueue a job per due website into a Redis/BullMQ queue.
2. Workers consume with `concurrency: N` and per-host locking.
3. Retries and backoff handled by the queue.
4. Idempotency preserved — the incident unique index still guarantees no
   duplicates.

Because the checker, classifier and incident service do not know how work is
scheduled, this change is confined to `src/lib/scheduler/`.

## 5. Database scaling

### Read path

- Dashboard queries are scoped to one user and a bounded time window.
- A `website_rollups_daily` table (website, day, checks, failures, avg/p95
  response time) removes the need to scan raw checks for long windows.

### Write path

- `monitoring_checks` is append-only and high-volume — the first table to
  partition when it exceeds ~10M rows.
- Partition by month on `checked_at`; drop old partitions instead of deleting
  rows (much cheaper).

### Connection management

- Use Neon's pooled connection string (pooled mode) in production.
- Never hold a client connection across a network request.

## 6. Compute scaling

- Web app: horizontal, stateless. No in-process state may be relied upon —
  the in-memory rate limiter is the known exception and is replaced by Redis
  at Stage 2.
- Workers: shard by `hash(website_id) % N` to avoid duplicate checks without
  coordination.

## 7. Cost control

The product must remain viable at ₹0 during the beta:

- Free tiers: Neon, Resend, Vercel, Fly.io.
- Retries are bounded; the engine never retries indefinitely.
- Retention prevents unbounded storage growth.
- Digest mode reduces email volume, the main metered cost.

## 8. Anti-patterns to avoid

- Long-running HTTP requests that perform checks — monitoring is always async.
- Shared mutable state between web instances.
- Unbounded arrays (check history) loaded fully into memory.
- Per-request DNS lookups for the same host (cache with a short TTL).
- Writing a row per check when the UI only needs a rollup.
- Trusting the client for plan limits, ownership or status.

## 9. Observability required before scaling

- Per-worker: checks/min, failure rate, p95 duration, queue depth.
- Per-user: websites monitored, plan.
- Platform: DB size, connection pool usage, email send rate, heartbeat age.

Without these numbers, scaling decisions are guesses.
