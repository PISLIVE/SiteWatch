# SiteWatch — Security

Security is a non-negotiable requirement of SiteWatch. This document defines
the threat model, the controls that must exist, and the checklist used to
verify them.

**Current implementation state:** the policies below are the _required_ target
state. Controls are marked ✅ only once implemented and covered by an executed
test. Nothing in this document is a claim of a passing test.

---

## 1. Threat model

SiteWatch accepts a URL from an untrusted user and then performs a server-side
HTTP request to it. That single fact creates the dominant risk in the system:
**the monitoring engine is a request proxy.** Everything else is secondary.

| #   | Threat                        | Impact                                                                         | Primary control                                              |
| --- | ----------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| T1  | SSRF to internal services     | Read cloud metadata, reach internal admin APIs, pivot into the private network | SSRF-safe fetcher (§4)                                       |
| T2  | SSRF via redirect             | Bypass URL-string validation by redirecting to a private IP                    | Redirect validation + no auto-follow (§4.3)                  |
| T3  | DNS rebinding                 | Hostname resolves public at validation time, private at connect time           | Resolve-then-pin (§4.4)                                      |
| T4  | Broken access control (IDOR)  | Read/act on another user's websites, incidents, notifications                  | Server-side ownership checks + RLS (§5)                      |
| T5  | Credential theft              | Session hijack, password reset abuse                                           | Better Auth, HttpOnly cookies, verified sessions (§3)        |
| T6  | Credential exposure in bundle | Service-role key leaks to browser                                              | Server-only module boundary, `NEXT_PUBLIC_*` allow-list (§6) |
| T7  | Email abuse                   | Spam relay via the notification system                                         | Rate limits, per-user quotas, template-only content (§8)     |
| T8  | Resource exhaustion / DoS     | Slow checks pile up, table growth, API abuse                                   | Timeouts, size caps, bounded concurrency, retention (§7, §9) |
| T9  | Stored XSS                    | SiteWatch account takeover via injected content                                | React escaping, CSP, no raw HTML rendering (§8)              |
| T10 | SQL injection                 | Cross-tenant data leak                                                         | Parameterised queries only (§5.3)                            |
| T11 | Open redirect                 | Phishing via SiteWatch links                                                   | Fixed redirect allow-list (§8)                               |
| T12 | Monitoring as a covert proxy  | Using SiteWatch to fetch third-party content                                   | SSRF controls + response size cap + no body storage          |

---

## 2. Authentication

- Better Auth with email/password. SiteWatch never handles raw passwords.
- Sessions are validated **server-side** on every protected request. The client
  never asserts "the user is logged in" as an authority.
- `proxy.ts` performs only _optimistic_ redirects (no session → redirect to
  `/login`). It is not an authorisation boundary.
- Email verification is required before a session can use paid or sensitive
  features.
- Password reset tokens are single-use and handled entirely by the auth
  provider.
- Session cookies: `HttpOnly`, `Secure`, `SameSite=Lax`.
- Logout invalidates the server-side session.

## 3. Authorization

- **Every** read and mutation of a user-owned resource is scoped by
  `user_id = auth.uid()` in the query _and_ re-checked in application code.
- Route handlers must resolve the current user before touching a resource.
  A `404` (not `403`) is returned for resources the caller does not own, to
  avoid confirming the existence of another tenant's data.
- Plan limits are enforced server-side; the frontend only mirrors them for UX.
- The monitoring worker uses the privileged (owner) client and is the _only_
  place that bypasses RLS. It must never serve data over HTTP without
  re-checking ownership.

## 4. SSRF protection (CRITICAL)

Implemented in `src/lib/security/safe-fetch.ts` — the **only** module
permitted to perform outbound HTTP to a user-supplied URL.

### 4.1 Input rules

- Scheme allow-list: `http:` and `https:` only. `file:`, `gopher:`, `ftp:`,
  `data:`, `dict:` and everything else is rejected.
- URL must parse and must contain a valid hostname.
- Port allow-list: `80`, `443`, `8080`, `8443` only (configurable).
- Credentials in the URL (`http://user:pass@host`) are stripped and never
  forwarded.
- No non-standard schemes, no IP-literal URLs are accepted _unless_ they pass
  the same IP-range checks below.

### 4.2 IP-range deny-list

The resolved address must not be:

- IPv4 loopback `127.0.0.0/8`
- IPv4 private `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`
- IPv4 link-local `169.254.0.0/16` (includes the cloud metadata endpoint
  `169.254.169.254`)
- IPv4 carrier-grade NAT `100.64.0.0/10`
- IPv4 multicast `224.0.0.0/4`, reserved `240.0.0.0/4`, `0.0.0.0/8`
- IPv6 loopback `::1`, unspecified `::`
- IPv6 unique-local `fc00::/7`
- IPv6 link-local `fe80::/10`
- IPv6 multicast `ff00::/8`
- IPv4-mapped/compatible IPv6 (`::ffff:a.b.c.d`) — unmapped and re-checked

Numeric IP encodings (decimal `2130706433`, octal `0177.0.0.1`, hex
`0x7f000001`, short forms `127.1`) are normalised and rejected.

### 4.3 Redirects

- Redirects are **not** followed automatically.
- Up to `MAX_REDIRECTS` (default 3) redirects are followed manually; each
  redirect target is re-validated against §4.1–§4.2 as a fresh URL.
- Redirects to a non-allow-listed scheme, a blocked IP, or a blocked port are
  refused.
- The final response body is never returned to the user. Only derived
  metadata (status, timing, headers of interest) is stored.

### 4.4 DNS rebinding

1. Resolve the hostname → list of A/AAAA records.
2. Validate **every** resolved address against the deny-list.
3. Pin the connection to a validated address for the duration of the request
   (no second resolution, no re-resolution mid-request).
4. If resolution yields no addresses → classify as `dns_failure`, not `down`.

### 4.5 Resource limits

| Limit                 | Default          |
| --------------------- | ---------------- |
| Connect timeout       | 5 s              |
| Total request timeout | 10 s             |
| Max response bytes    | 256 KiB          |
| Max redirects         | 3                |
| Per-host concurrency  | 1                |
| Retry attempts        | 2 (with backoff) |

Response bodies are streamed and truncated, never buffered whole.

## 5. Database security

### 5.1 Row Level Security

Every user-owned table has RLS **enabled** and an explicit policy. Policies
compare `user_id` against `sitewatch.current_user_id()`, which reads the
session GUC `app.user_id` set per transaction by the data access layer. The
database owner role has `BYPASSRLS` and is used only by the worker and admin
scripts.

### 5.2 Least privilege

- The web application connects as `sitewatch_app`, a role created with
  `NOSUPERUSER NOBYPASSRLS`. It cannot read other users' rows even if
  application code is buggy.
- The privileged connection string (`DATABASE_ADMIN_URL`) exists only in
  server-side worker code and is never referenced from a client component.

### 5.3 Query safety

- Only the query builder / parameterised APIs are used. String interpolation
  of user input into SQL is forbidden.
- Migrations are versioned and never edited after being applied.

### 5.4 Audit trail

Privileged or sensitive actions (website created/deleted, monitoring toggled,
notification preferences changed) write an `audit_logs` row.

## 6. Secrets management

- All secrets live in environment variables (see `.env.example`).
- Only `NEXT_PUBLIC_*` variables reach the browser, and none of them may be
  secret. `DATABASE_URL`, `DATABASE_ADMIN_URL` and `BETTER_AUTH_SECRET` are
  server-only.
- `.env`, `.env*.local` are git-ignored. `.env.example` contains placeholders
  only.
- Secret values are never logged. Loggers redact `authorization`, `cookie`,
  `apikey` and `*_KEY` / `*_SECRET` / `*_TOKEN` fields.

## 7. API security

- All mutating endpoints require a valid session.
- Zod schema validation on body, query and path parameters.
- Request body size limit (64 KiB default).
- Rate limiting on sensitive endpoints (sign-in, sign-up, password reset,
  website create, and any monitoring trigger exposed over HTTP).
- Errors returned to clients are generic; internal details go to the
  structured log, never to the response body.
- CORS: same-origin by default. No wildcard origins with credentials.
- Only the HTTP methods a route implements are accepted; other methods → 405.

## 8. Additional controls

- **XSS** — React auto-escaping everywhere; no `dangerouslySetInnerHTML` on
  user content; strict Content-Security-Policy.
- **CSRF** — SameSite cookies + server-side token on state-changing
  cross-origin requests; Better Auth uses HttpOnly cookies.
- **Clickjacking** — `X-Frame-Options: DENY` / CSP `frame-ancestors 'none'`.
- **Open redirects** — redirects are internal paths only; external targets
  must be in an allow-list.
- **Email abuse** — notification content is template-only (no user HTML),
  per-user send rate limits, and a global daily send cap.
- **Dependency risk** — `bun audit` runs in CI; new dependencies require a
  written reason and must be free.
- **Error disclosure** — stack traces and SQL are never returned to clients.

## 9. Data retention

| Data                | Retention                                          |
| ------------------- | -------------------------------------------------- |
| `monitoring_checks` | Plan-dependent (FREE 30 days, PRO/AGENCY 365 days) |
| `incidents`         | 24 months                                          |
| `notifications`     | 12 months                                          |
| `audit_logs`        | 12 months                                          |

Retention is enforced by a scheduled cleanup job in the worker.

## 10. Security testing checklist

Verification is done by the test suites described in `docs/TESTING.md`.

A box is ticked only when an **executed** test covers the control.

- [x] Unauthenticated request to a protected endpoint → 401
      (`tests/unit/api/responses.test.ts`)
- [x] User B requests User A's website → 404
      (`tests/integration/website-management.test.ts`,
      `tests/integration/rls-isolation.test.ts`)
- [ ] Service-role key not present in any client bundle
- [x] `http://localhost`, `http://127.0.0.1`, `http://[::1]` rejected
      (`tests/unit/security/ip-guard.test.ts`, `url-policy.test.ts`)
- [x] `http://10.0.0.1`, `http://192.168.1.1`, `http://172.16.0.1` rejected
- [x] `http://169.254.169.254` (cloud metadata) rejected
- [x] `http://0x7f000001`, `http://2130706433`, `http://0177.0.0.1` rejected
- [x] `http://[fc00::1]`, `http://[fe80::1]` rejected
- [x] `ftp://`, `file://`, `gopher://`, `data:` rejected
- [x] Public host redirecting to `http://127.0.0.1` rejected
      (`tests/unit/security/safe-fetch.test.ts`)
- [x] Redirect chain exceeding the limit rejected
      (`tests/unit/security/safe-fetch.test.ts`)
- [x] Hostname resolving to a private address rejected
      (`tests/unit/security/safe-fetch.test.ts`; every resolved address is
      checked, so a public+private split is rejected too)
- [x] Non-allow-listed port rejected (`url-policy.test.ts`)
- [x] URL with embedded credentials rejected (`url-policy.test.ts`)
- [x] Oversized response truncated, not fully read
      (`safe-fetch.network.test.ts`; the cap is enforced while streaming and
      the socket is destroyed on overflow)
- [x] Zod rejects malformed UUIDs and invalid payloads
      (`tests/unit/validation/website.test.ts`); oversized **request bodies**
      are rejected by `src/lib/api/handlers.ts` but are not yet covered by a
      test
- [ ] Rate limit triggers after the configured threshold
      (rate limiting is not implemented yet)
- [x] Passwords never logged, never stored in plaintext
      (`tests/integration/auth-flow.test.ts` checks the stored hash)
- [x] Error responses contain no stack traces or SQL
      (`tests/unit/api/responses.test.ts`)

## 10.1 Controls implemented in Phase 4

| Control | Where | Test |
| --- | --- | --- |
| URL allow-list (scheme, credentials, port, blocked host) | `src/lib/security/url-policy.ts` | `tests/unit/security/url-policy.test.ts` |
| IP classification incl. decimal/octal/hex forms | `src/lib/security/ip-guard.ts` | `tests/unit/security/ip-guard.test.ts` |
| Boundary validation of every write payload | `src/lib/validation/website.ts` | `tests/unit/validation/website.test.ts` |
| 64 KiB request body limit | `src/lib/api/handlers.ts` | not yet covered |
| Server-side plan limits | `src/lib/plan-limits.ts` | `tests/unit/plan-limits.test.ts`, integration |
| Plan limit checked inside the write transaction | `src/lib/db/queries/websites.ts` | integration |
| Ownership scoping by RLS on every user-owned table | `drizzle/0001_rls_policies.sql` | `tests/integration/rls-isolation.test.ts` |
| Audit trail for create, update, toggle, delete | `src/lib/db/queries/websites.ts` | integration |
| No internal details in API error responses | `src/lib/api/responses.ts` | `tests/unit/api/responses.test.ts` |

## 10.2 Controls implemented in Phase 5

| Control | Where | Test |
| --- | --- | --- |
| Single outbound door with resolve-then-pin | `src/lib/security/safe-fetch.ts` | `tests/unit/security/safe-fetch*.test.ts` |
| Every resolved address checked (no mixed public/private) | `src/lib/security/safe-fetch.ts` | `tests/unit/security/safe-fetch.test.ts` |
| Each redirect hop re-validated through the same policy | `src/lib/security/safe-fetch.ts` | `tests/unit/security/safe-fetch.test.ts` |
| Streaming body cap with socket destroy | `src/lib/security/safe-fetch.ts` | `tests/unit/security/safe-fetch.network.test.ts` |
| TLS inspection also pins + IP-checks (no raw connect) | `src/lib/monitoring/ssl-checker.ts` | integration, worker smoke |
| Threshold-gated status transitions | `src/lib/db/queries/monitoring.ts` | `tests/integration/monitoring-persistence.test.ts` |
| Worker uses admin client only inside `src/workers` + `db/queries/monitoring.ts` | `src/lib/db/queries/monitoring.ts` | integration |

## 11. Incident reporting

Report suspected vulnerabilities privately to the repository owner. Include
reproduction steps and impact. Do not open a public issue for an unpatched
vulnerability. Acknowledgement within 3 business days; fix plan within 7 days
of confirmation.
