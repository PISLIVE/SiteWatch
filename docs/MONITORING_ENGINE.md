# SiteWatch — Monitoring Engine

The monitoring engine is the core of SiteWatch. It runs as an **independent
Node/TypeScript process** (`src/workers/index.ts`), never inside a web request
and never inside a serverless function that is only invoked by a page load.

**Implementation status:** Phases 5–7 implement the check pipeline, the
read/display path and incidents end to end — the scheduler, the worker loop,
the SSRF-safe fetcher, the HTTP and TLS checkers, the classifier, persistence
of `monitoring_checks`, uptime/response-time history with charts, SSL status
with an expiry countdown and warnings, and incident open/resolve with
deduplication, a history page and active incident banners. Email
notifications (Phase 8) are **not** implemented yet; the worker records checks,
logs SSL warnings and maintains incidents only.

---

## 1. Responsibilities

1. Decide which websites are due for a check (interval-aware).
2. Execute a check safely (SSRF-protected HTTP + TLS inspection).
3. Classify the result (`up` / `degraded` / `down` / error class).
4. Maintain consecutive failure/success counters and the website status.
5. Open incidents only after confirmed failure; resolve them on confirmed
   recovery.
6. Persist `monitoring_checks` and update `websites`.
7. Emit notifications for outages, recoveries and SSL expiry warnings.

## 2. Components

| Component             | Interface                          | Responsibility                                      |
| --------------------- | ---------------------------------- | --------------------------------------------------- |
| `Scheduler`           | `start()`, `stop()`, `now()`       | Decides when work happens                           |
| `IntervalScheduler`   | implements `Scheduler`             | Polls for due websites at `MONITOR_TICK_SECONDS`    |
| `JobRunner`           | `run(job)`                         | Executes one website check with bounded concurrency |
| `HttpChecker`         | `check(url, config): CheckResult`  | HTTP availability + timing                          |
| `SslChecker`          | `inspect(host): SslResult`         | Certificate details                                 |
| `Classifier`          | `classify(result, config): Status` | Maps raw results to a status                        |
| `IncidentService`     | `open()`, `resolve()`              | Incident lifecycle with thresholds                  |
| `NotificationService` | `notify()`                         | Queues and delivers email                           |
| `RetentionService`    | `run()`                            | Deletes expired monitoring history                  |

Provider-specific code is isolated: the `Scheduler` interface exists so the
interval poller can later be replaced by a Redis/BullMQ queue without touching
the checker, classifier or incident logic.

## 3. Check pipeline

```
runCheck(website)
  ├─ config = loadMonitoringConfig(website)
  ├─ if (!website.monitoringEnabled) → status = paused, skip
  ├─ http = await HttpChecker.check(url, config)
  │    ├─ url = normalizeAndValidate(url)        (Zod + IP guard)
  │    ├─ addresses = await dns.lookup(host)      (resolve once)
  │    ├─ every address must pass ipGuard        (else → blocked_error)
  │    ├─ request with pinned address, timeout, size cap, no auto-redirect
  │    └─ returns { statusCode, responseTimeMs, errorClass, finalUrl }
  ├─ ssl = config.sslEnabled ? await SslChecker.inspect(host) : null
  ├─ result = Classifier.classify(http, config)
  ├─ persist monitoring_checks row
  ├─ update website counters + status
  ├─ IncidentService: maybe open / resolve
  └─ NotificationService: maybe notify
```

### 3.1 Timing

`response_time_ms` measures the **total request duration** (connect + TLS +
TTFB + first byte) as observed by the client. It is _not_ a browser
performance metric and must not be presented as one.

### 3.2 Error classes

| Class                | Meaning                                                 |
| -------------------- | ------------------------------------------------------- |
| `dns_failure`        | Hostname did not resolve                                |
| `connection_refused` | TCP connection actively refused                         |
| `timeout`            | Connect, TLS or read timeout exceeded                   |
| `tls_error`          | TLS handshake or certificate validation failed          |
| `http_error`         | Server responded with a non-accepted status             |
| `response_too_large` | Body exceeded `MAX_RESPONSE_BYTES`                      |
| `blocked_address`    | The target resolved to a forbidden address (SSRF guard) |
| `unknown`            | Unclassified failure                                    |

## 4. Status classification

```text
if (!monitoringEnabled)              → paused
if (check was missed / worker error) → unknown
if (errorClass in [dns_failure, connection_refused, timeout, tls_error]) → down
if (httpStatus not in expectedStatusCodes)  → degraded
otherwise                              → operational
```

`degraded` means the site answered but in a questionable way (e.g. 503).
`down` means the site could not be reached at all.

## 5. Failure and recovery confirmation

Flapping is the fastest way to destroy trust in a monitoring tool. Therefore:

- An incident is **opened** only after `failure_threshold` **consecutive**
  failed checks (default 3).
- An incident is **resolved** only after `recovery_threshold` **consecutive**
  successful checks (default 2).
- Thresholds are per-website (`monitoring_configs`) and bounded by the plan.
- The website status flips to `down` as soon as the failure threshold is met,
  not on the first failure.

### 5.1 Incident state machine

```
        failure_threshold failures
  oper/degraded ─────────────────────────► down
       ▲                                      │
       │  recovery_threshold successes       │
       └──────────────────────────────────────┘

  Opening an incident when one is already open → no-op (dedupe).
  Opening while a *resolved* incident exists   → new incident row.
```

### 5.2 Deduplication guarantees

- Partial unique index `incidents_one_open_per_website` — at most one open
  incident per website, enforced by the database, not just application code.
- Notification `dedupe_key` is unique:
  - `down:<incident_id>`
  - `recovery:<incident_id>`
  - `ssl_expiry:<website_id>:<expiry_date>`

**Implementation (Phase 7).** The decision is a pure function,
`decideIncidentAction` in `src/lib/monitoring/incidents.ts`. `persistCheck`
applies it inside the same transaction as the check and status update, so a
check, its counter change and its incident cannot disagree:

- `open` — on a confirmed `down` with an open-incident lookup miss; inserted
  with `onConflictDoNothing` so a race folds into `increment`
  (`failed_check_count` set to the current failure streak).
- `increment` — when an incident is already open and the site keeps failing.
- `resolve` — on confirmed recovery; sets `resolved_at` and `duration_seconds`.
- `none` — otherwise. A sustained `degraded` (5xx) site does **not** open an
  incident; only a confirmed `down` does. Pausing monitoring resolves any open
  incident.

The `degraded` and `ssl` trigger types exist in the schema but are not used
yet.

## 6. SSL monitoring

- TLS handshake performed directly to the host (port 443 by default) with a
  bounded timeout, using the same host validation as the HTTP checker.
- Captured: subject, issuer, `notBefore`, `notAfter`, serial, protocol, and
  whether the chain validates against the system trust store.
- A certificate is `expiring` when `notAfter - now <= ssl_warning_days`
  (default 14, user-configurable).
- A certificate that fails validation is reported as `invalid` and raises a
  warning notification (and can mark the site `degraded`).

### 6.1 Read path and UI (Phase 6)

The web app never uses the worker's privileged client. It reads history
through `queries/monitoring-history.ts`, which runs inside `withUser` so RLS
scopes checks to websites the caller owns.

- `listWebsiteChecks` and `getLatestCheck` feed the website detail page.
- `listLatestChecksByWebsite` (a max-timestamp subquery) feeds the dashboard's
  SSL warning surface.
- Pure helpers in `src/lib/monitoring/history.ts` turn raw rows into the
  figures shown:
  - `summariseUptime` — counts per outcome, uptime percentage and mean
    response time, within the plan's retention window.
  - `buildResponseSeries` — the latency points for the response-time chart.
  - `summariseSsl` / `sslWarningDue` — certificate status and expiry.

SSL expiry **detection** is implemented: `findExpiringSsl` (worker) and the
dashboard surface list certificates that are expired, untrusted, or inside
`SSL_EXPIRY_WARNING_DAYS`. Email dispatch is Phase 8; the worker logs the
detection each cycle.

## 7. Worker loop

```ts
while (running) {
  const due = await claimDueWebsites(limit) // bounded batch
  await runWithConcurrency(due, MONITOR_MAX_CONCURRENCY, runCheck)
  await sleep(MONITOR_TICK_SECONDS)
}
```

Guarantees:

- **Bounded concurrency** — at most `MONITOR_MAX_CONCURRENCY` checks in flight.
- **Per-host serialisation** — one check per host at a time, so a slow site
  cannot be checked repeatedly in parallel.
- **Idempotency** — re-running a check overwrites nothing incorrectly; check
  rows are append-only and incidents are deduped by the unique index.
- **Graceful shutdown** — `SIGTERM` stops the loop and lets in-flight checks
  finish within a timeout.
- **Heartbeat** — the worker writes a heartbeat so the dashboard can detect
  that monitoring has stopped.

### 7.1 Free-tier caveat

Continuous execution is not guaranteed by serverless platforms. On Vercel,
cron functions are typically limited to once-per-minute invocations and are
not suitable for a 30-second poll loop. The free beta therefore runs the
worker on an always-on host (or a local machine). See `docs/DEPLOYMENT.md`.

## 8. Notification flow

```
NotificationService.notify(event)
  ├─ load preferences for the user
  ├─ skip if the event type is disabled
  ├─ compute dedupe_key
  ├─ insert notifications row (unique dedupe_key → duplicate is a no-op)
  ├─ render template (no user-supplied HTML)
  ├─ send via EmailProvider
  └─ update status / attempts / sent_at; retry with backoff on failure
```

Retries: 3 attempts, exponential backoff (1 min, 5 min, 30 min). A failed
notification is never silently dropped — it stays in the table with its error
for inspection.

## 9. Retention job

Runs daily in the worker:

- deletes `monitoring_checks` older than the plan retention window,
- deletes `incidents` older than 24 months,
- deletes `notifications` and `audit_logs` older than 12 months.

Deletion happens in batches (e.g. 10k rows per statement) to avoid long
locks.

## 10. Observability

Structured JSON logs with: `timestamp`, `level`, `component`, `websiteId`,
`checkId`, `durationMs`, `outcome`, `errorClass`. Secrets are redacted.

Metrics to track:

- checks per minute, success rate
- p50/p95 response time
- open incidents
- worker heartbeat age
- notification send failures
