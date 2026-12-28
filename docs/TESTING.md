# SiteWatch — Testing Strategy

## 1. Principles

- **Test the security boundary.** The SSRF guard and the ownership checks are
  the two places a bug becomes a breach.
- **No fabricated results.** A test is only "passing" if it was executed and
  the command exited zero. Report the actual command output.
- **Deterministic tests.** No test may depend on a real external site, a
  live Resend account, or wall-clock timing.
- **Time is injected.** Functions that reason about time take a `now`
  parameter so expiry and threshold logic is testable.

## 2. Tooling

| Suite       | Runner                        | Location            |
| ----------- | ----------------------------- | ------------------- |
| Unit        | Vitest                        | `tests/unit`        |
| Integration | Vitest + a real PostgreSQL database | `tests/integration` |
| E2E         | Playwright                    | `tests/e2e`         |
| Lint        | ESLint                        | —                   |
| Types       | `tsc --noEmit`                | —                   |

Scripts in `package.json`:

```json
{
  "test": "vitest run tests/unit --passWithNoTests",
  "test:integration": "vitest run tests/integration --passWithNoTests",
  "test:watch": "vitest",
  "test:coverage": "vitest run --coverage",
  "lint": "eslint .",
  "typecheck": "tsc --noEmit"
}
```

`vitest.config.ts` loads `dotenv/config` and aliases `server-only` to a no-op
stub (`tests/stubs/server-only.ts`) so server modules can be imported in
tests.

## 3. Unit test matrix

### 3.1 SSRF / `safe-fetch` (highest priority)

| #   | Case                                          | Expected                         |
| --- | --------------------------------------------- | -------------------------------- |
| 1   | `http://localhost/`                           | rejected                         |
| 2   | `http://localhost:8080/`                      | rejected                         |
| 3   | `http://127.0.0.1/`                           | rejected                         |
| 4   | `http://127.1/`                               | rejected                         |
| 5   | `http://2130706433/` (decimal)                | rejected                         |
| 6   | `http://0x7f000001/` (hex)                    | rejected                         |
| 7   | `http://0177.0.0.1/` (octal)                  | rejected                         |
| 8   | `http://10.0.0.1/`                            | rejected                         |
| 9   | `http://172.16.0.1/`                          | rejected                         |
| 10  | `http://192.168.1.1/`                         | rejected                         |
| 11  | `http://169.254.169.254/` (cloud metadata)    | rejected                         |
| 12  | `http://[::1]/`                               | rejected                         |
| 13  | `http://[fc00::1]/` (ULA)                     | rejected                         |
| 14  | `http://[fe80::1]/` (link-local)              | rejected                         |
| 15  | `http://[::ffff:127.0.0.1]/` (IPv4-mapped)    | rejected                         |
| 16  | `ftp://example.com/`                          | rejected (scheme)                |
| 17  | `file:///etc/passwd`                          | rejected (scheme)                |
| 18  | `gopher://example.com/`                       | rejected (scheme)                |
| 19  | `data:text/html,x`                            | rejected (scheme)                |
| 20  | `http://user:pass@example.com/`               | rejected (credentials)           |
| 21  | `http://example.com:22/`                      | rejected (port not allow-listed) |
| 22  | hostname resolving to `127.0.0.1`             | rejected (DNS resolution)        |
| 23  | hostname resolving to `169.254.169.254`       | rejected                         |
| 24  | hostname resolving to both public and private | rejected (all addresses checked) |
| 25  | public URL redirecting to `http://127.0.0.1/` | redirect refused                 |
| 26  | redirect chain of length > limit              | refused                          |
| 27  | redirect to `file://`                         | refused                          |
| 28  | public URL                                    | allowed, response accepted       |
| 29  | response body over `MAX_RESPONSE_BYTES`       | truncated, no error              |
| 30  | request exceeding timeout                     | aborted, classified `timeout`    |

Cases 1–30 are exercised in `tests/unit/security/safe-fetch.test.ts` (policy,
resolution and redirect cases, with an injected resolver/request) and
`tests/unit/security/safe-fetch.network.test.ts` (a real local HTTP server:
status+body, Host header, timeout abort, body cap, redirect returned unfollowed).

### 3.2 IP guard

- Each range in `SECURITY.md` §4.2 tested individually.
- Numeric encodings normalised to dotted-decimal before checking.
- IPv6 compressed and expanded forms handled.
- Boundary addresses (e.g. `10.0.0.0`, `10.255.255.255`, `172.15.255.255`,
  `172.32.0.0`) verified.

### 3.3 URL normalisation and validation

- Adds `https://` when the scheme is missing.
- Lowercases the host, strips the default port, removes the fragment.
- Preserves a meaningful path; strips a trailing `?` with empty query.
- Rejects URLs longer than 2048 chars.

### 3.4 Classification

| Input                     | Expected status              |
| ------------------------- | ---------------------------- |
| 200 within expected codes | `operational`                |
| 404 (server responded)    | `operational` by default set |
| 503                       | `degraded`                   |
| 429                       | `degraded`                   |
| ECONNREFUSED              | `down`                       |
| ENOTFOUND                 | `down`                       |
| timeout                   | `down`                       |
| TLS handshake failure     | `down`                       |
| no check recorded         | `unknown`                    |

### 3.5 Incident lifecycle

- 2 failures with threshold 3 → **no** incident, website still `operational`.
- 3 consecutive failures with threshold 3 → incident opened, website `down`.
- Failure, success, failure (non-consecutive) → **no** incident.
- 2 consecutive successes with threshold 2 → incident resolved,
  `resolved_at` and `duration_seconds` set.
- Opening while an incident is open → no second incident.
- Two incidents for the same website over time → two rows, correctly ordered.

Covered by `tests/unit/monitoring/incidents.test.ts` (the decision) and
`tests/integration/incidents.test.ts` (thresholds, dedupe, partial recovery,
resolution and the DB-level one-open rule).

### 3.6 SSL expiry

- `notAfter` in 5 days with a 14-day window → `expiring`.
- `notAfter` in 30 days with a 14-day window → `valid`.
- `notAfter` in the past → `invalid`.
- Boundary: exactly `ssl_warning_days` → `expiring`.

### 3.7 Response-time calculations

- Uptime % over a window with missed checks excluded (and reported as
  "unknown", not as uptime).
- Average response time ignores null values.
- Percentile calculation over a sorted sample.

## 4. Integration test matrix

| Area          | Cases                                                                                                                 |
| ------------- | --------------------------------------------------------------------------------------------------------------------- |
| Auth          | signup creates a profile row; login sets a session; logout clears it; unverified email cannot use protected routes    |
| RLS           | user A cannot select/update/delete user B's website, config, check, incident, notification; user A can read their own |
| Websites      | create via API with the user-scoped client; plan limit enforced; duplicate URL → 409; invalid URL → 400               |
| Monitoring    | worker writes a check row; counters update; incident opens at the threshold; dedupe prevents a second open incident   |
| Notifications | dedupe key prevents a duplicate row; failed send increments `attempts`; preferences suppress a type                   |

RLS tests require a real PostgreSQL instance. They read `DATABASE_URL` and
`DATABASE_ADMIN_URL` from the environment and **fail loudly** when those are
absent — never silently pass.

### 4.1 Implemented suites

| Suite                                      | Tests | Covers                                                                                     |
| ------------------------------------------ | ----- | ------------------------------------------------------------------------------------------ |
| `tests/integration/auth-flow.test.ts`      | 5     | sign-up stores a hashed password; unverified email refused; session issued; bad credentials  |
| `tests/integration/rls-isolation.test.ts`  | 14    | role privileges; cross-tenant select/update/delete on every user-owned table                 |
| `tests/integration/website-management.test.ts` | 13 | create, duplicate URL, private address, plan limit, interval guard, cross-user isolation, update, toggle, delete, audit trail |
| `tests/integration/monitoring-persistence.test.ts` | 8 | status/counter transitions against thresholds, `claimDueWebsites` due-window and paused-skip |
| `tests/integration/monitoring-history.test.ts` | 6 | own-check reads, `since`/limit filters, latest-per-website, RLS isolation and `findExpiringSsl` |
| `tests/integration/incidents.test.ts` | 6 | open at threshold, increment (no duplicate), DB one-open rule, partial recovery, resolution, RLS reads |

Unit suites added in Phase 5 (all in `tests/unit`):

| Suite | Tests | Covers |
| --- | --- | --- |
| `security/safe-fetch.test.ts` | 27 | SSRF policy, DNS resolution, redirects, body cap, timeout, error classification |
| `security/safe-fetch.network.test.ts` | 6 | real local HTTP server: status, Host header, user agent, timeout, body cap, redirect |
| `monitoring/classifier.test.ts` | 13 | outcome/status mapping and failure counting |
| `monitoring/scheduler.test.ts` | 5 | interval ticks, no overlap, graceful stop |
| `monitoring/job-runner.test.ts` | 4 | bounded concurrency, per-host serialisation |
| `monitoring/pipeline.test.ts` | 5 | HTTP+SSL composition, paused skip, persistence payload |
| `monitoring/history.test.ts` | 18 | uptime/latency summaries, response series, SSL status and warning window |
| `monitoring/incidents.test.ts` | 8 | incident open/increment/resolve decisions across thresholds |

Each website-management test creates its own throwaway user, so the free
plan's five-website limit never leaks between tests.

## 5. E2E scenarios (Playwright)

1. Sign up → land on the dashboard → empty state shown.
2. Log in → dashboard shows the user's site.
3. Add a website → appears in the list with status `unknown`.
4. View website detail → shows config, recent checks, incidents.
5. Pause monitoring → status becomes `paused`.
6. Delete a website → confirmation → removed.
7. View incident history.
8. Change notification preferences → persisted after reload.
9. Log out → redirected to `/sign-in` → protected page is unreachable.
10. Direct navigation to `/dashboard` while logged out → redirected.

E2E runs against a locally seeded database; monitoring checks are stubbed via
a test flag so no external network calls occur.

## 6. Security test matrix

Mirror of `SECURITY.md` §10. These are executed, not aspirational:

- Unauthenticated request to every protected endpoint → `401`.
- Cross-user access to every user-owned resource → `404`.
- Service-role key absent from the client bundle (`grep` the built output).
- SSRF cases 1–30 from §3.1.
- Zod rejects malformed UUIDs, invalid URLs and oversized bodies.
- Rate limit triggers after the configured threshold.
- Error responses contain no stack trace or SQL.
- Passwords and tokens never appear in logs.

## 7. CI

```yaml
# .github/workflows/ci.yml (conceptual)
- bun install --frozen-lockfile
- bun run typecheck
- bun run lint
- bun run test
- bun run test:integration # requires DATABASE_URL and DATABASE_ADMIN_URL secrets
- bun run build
```

E2E runs on pull requests to `main` only, with Playwright's browser install
step.

## 8. Reporting

When asked to verify work, run the command and report:

- the exact command,
- the exit code,
- the pass/fail counts,
- any tests that were skipped and why.

Never state that tests passed without executing them.
