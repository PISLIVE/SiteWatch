# SiteWatch — API Reference

REST-style endpoints exposed as Next.js route handlers under `src/app/api`.
All request and response bodies are JSON (`application/json`).

**Implementation status:** the contract below is the target for the Phase 2–8
implementation. The website endpoints in §2 (`POST /api/websites`,
`GET /api/websites`, `GET|PATCH|DELETE /api/websites/{id}` and
`POST /api/websites/{id}/toggle`) are live as of Phase 4. Every other
endpoint in this document is still to be implemented.

---

## 1. Conventions

### Authentication

Authenticated endpoints read the session from the HttpOnly session cookie
established by Better Auth. There are no bearer tokens in the browser.

```http
Cookie: sb-<project-ref>-auth-token=...
```

Requests without a valid session return `401`.

### Authorization

Every resource route resolves the resource **scoped to the caller**. A
resource that exists but belongs to another user returns `404` (not `403`) so
that ownership cannot be probed.

### Response envelope

Success:

```json
{ "data": { ... } }
```

Failure:

```json
{ "error": { "code": "validation_error", "message": "Invalid request", "details": [] } }
```

`message` is safe for end users. Internal details (stack traces, SQL) are
never included — they are logged server-side with a request id.

### Error codes

| HTTP | `code`               | Meaning                                              |
| ---- | -------------------- | ---------------------------------------------------- |
| 400  | `validation_error`   | Payload failed schema validation                     |
| 401  | `unauthenticated`    | Missing or invalid session                           |
| 403  | `forbidden`          | Authenticated but not permitted (e.g. plan limit)    |
| 404  | `not_found`          | Resource missing **or** not owned by the caller      |
| 405  | `method_not_allowed` | Route does not implement the method                  |
| 409  | `conflict`           | Duplicate resource (e.g. same URL already monitored) |
| 413  | `payload_too_large`  | Body above the size limit                            |
| 429  | `rate_limited`       | Rate limit exceeded; `Retry-After` header set        |
| 500  | `internal_error`     | Unexpected server error                              |

### Rate limits

Applied per identifier (session user id, else IP) on sensitive endpoints.

| Endpoint                                  | Limit      |
| ----------------------------------------- | ---------- |
| `POST /api/websites`                      | 20 / hour  |
| `POST /api/auth/*` (login, signup, reset) | 10 / 60 s  |
| `GET /api/*` (read)                       | 120 / 60 s |

Limits are configurable via `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_SECONDS`.

### Request size limit

64 KiB per request body. Larger bodies → `413`.

---

## 2. Websites

> **Implemented in Phase 4.** The resource returned by every website endpoint
> is the website row plus its monitoring config, nested under `config`:

```json
{
  "data": {
    "id": "...",
    "userId": "...",
    "name": "My Blog",
    "url": "https://example.com",
    "host": "example.com",
    "status": "unknown",
    "monitoringEnabled": true,
    "consecutiveFailures": 0,
    "consecutiveSuccesses": 0,
    "lastCheckedAt": null,
    "lastStatusChangeAt": null,
    "lastResponseTimeMs": null,
    "lastHttpStatus": null,
    "lastErrorClass": null,
    "createdAt": "...",
    "updatedAt": "...",
    "config": {
      "id": "...",
      "websiteId": "...",
      "intervalSeconds": 300,
      "timeoutMs": 10000,
      "failureThreshold": 3,
      "recoveryThreshold": 2,
      "expectedStatusCodes": [200, 201, 204, 301, 302, 304, 401, 403, 404, 405, 410],
      "followRedirects": true,
      "sslEnabled": true,
      "createdAt": "...",
      "updatedAt": "..."
    }
  }
}
```

### `POST /api/websites`

Create a monitored website.

Request:

```json
{
  "name": "My Blog",
  "url": "https://example.com",
  "intervalSeconds": 300
}
```

Validation:

- `name`: string, 1–100 chars.
- `url`: absolute http/https URL, no credentials, host must not be a blocked
  address, port must be allow-listed. Normalised before storage.
- `intervalSeconds`: optional int, ≥ 30, must be within the plan's allowed
  values.

Responses:

- `201` — created, returns the website resource.
- `400` — invalid URL or payload.
- `409` — this URL is already monitored by the user.
- `403` — plan website limit reached.

```json
{
  "data": {
    "id": "...",
    "name": "My Blog",
    "url": "https://example.com",
    "status": "unknown",
    "monitoringEnabled": true
  }
}
```

### `GET /api/websites`

List the caller's websites with a summary status.

Query parameters:

- `status` — optional filter: `operational|degraded|down|unknown|paused`.
- `page` — 1-based, default 1.
- `pageSize` — default 20, max 100.

Response:

```json
{
  "data": {
    "items": [ { "id": "...", "name": "My Blog", "...": "..." } ],
    "total": 1,
    "page": 1,
    "pageSize": 20
  }
}
```

### `GET /api/websites/{id}`

Return one website owned by the caller, including its monitoring config.

The summary metrics called for here (uptime % over the window, average
response time, SSL expiry) arrive with the monitoring engine in Phase 6 and
are **not** part of the response yet.

### `PATCH /api/websites/{id}`

Update `name`, `url`, `monitoringEnabled`, or monitoring config fields
(`intervalSeconds`, `timeoutMs`, `failureThreshold`, `recoveryThreshold`,
`sslEnabled`).

Changing the URL re-validates it fully. At least one field must be present.

`expectedStatusCodes` is not writable through this endpoint yet; it is
configured by the monitoring engine.

### `DELETE /api/websites/{id}`

Remove the website and its dependent rows (config, checks, incidents,
notifications). Requires confirmation in the UI; the endpoint itself is
unconditional.

Response: `{ "data": { "id": "...", "name": "...", "url": "..." } }`.

### `POST /api/websites/{id}/toggle`

Enable or disable monitoring for a website. Returns the updated resource.

Request body: `{ "monitoringEnabled": true | false }`.

### `GET /api/websites/{id}/checks`

Recent monitoring checks for a website.

Query parameters: `range` (`1h|24h|7d|30d|90d`, default `24h`), `limit`
(default 100, max 500).

```json
{
  "data": [
    {
      "checkedAt": "2026-01-01T00:00:00.000Z",
      "httpStatus": 200,
      "responseTimeMs": 142,
      "result": "up",
      "errorClass": null
    }
  ]
}
```

### `GET /api/websites/{id}/incidents`

Incident history for a website (newest first), with duration.

---

## 3. Incidents

### `GET /api/incidents`

List the caller's incidents across all websites.

Query parameters: `status` (`open|resolved`), `websiteId`, `page`, `pageSize`.

### `GET /api/incidents/{id}`

One incident owned by the caller.

Incidents are **not** created, updated or deleted through the API — they are
produced by the monitoring engine. There is intentionally no `POST` on
incidents.

> **Status:** the incident view is rendered server-side from
> `src/lib/db/queries/incidents.ts` (Phase 7). The HTTP endpoints above remain
> the planned public surface and are not yet implemented.

---

## 4. Notifications

### `GET /api/notifications`

Delivery history for the caller: type, status, attempts, sent timestamp.

### `GET /api/notifications/preferences`

Current preferences.

### `PATCH /api/notifications/preferences`

```json
{
  "notifyDown": true,
  "notifyRecovery": true,
  "notifySslExpiry": true,
  "sslWarningDays": 14,
  "digest": "immediate"
}
```

`sslWarningDays` ∈ {7, 14, 30, 60}.

### `POST /api/notifications/test`

Send a test email to the signed-in user. Rate-limited to 3/hour. Disabled
entirely when `EMAIL_DISABLED=true`.

---

## 5. Account

### `GET /api/me`

The caller's profile, plan, and usage summary.

```json
{
  "data": {
    "id": "...",
    "email": "a@b.c",
    "plan": "free",
    "usage": { "websites": 2, "websiteLimit": 5 }
  }
}
```

### `PATCH /api/me`

Update `displayName`.

---

## 6. Internal endpoints

Accessible only to the worker, authenticated with the `INTERNAL_API_SECRET`
header. Never exposed publicly and never used by the web app.

### `POST /api/internal/heartbeat`

Worker liveness heartbeat: `{ "version": "...", "startedAt": "...", "checks": 12 }`.
The dashboard can show "monitoring engine last seen".

### `GET /api/internal/due-websites`

Returns websites whose next check is due, limited by `limit` (max 500).

These endpoints are excluded from the public API surface by the same
allow-list mechanism that protects the admin database credentials.

---

## 7. HTTP status semantics used by the monitor

The monitor does **not** treat every non-2xx as downtime.

| Class    | Examples                                              | Website status                   |
| -------- | ----------------------------------------------------- | -------------------------------- |
| Success  | 2xx, 3xx, 401, 403, 404, 405, 410                     | `operational` (server responded) |
| Degraded | 429, 500, 502, 503, 504                               | `degraded`                       |
| Down     | connection refused, DNS failure, timeout, TLS failure | `down`                           |
| Unknown  | missed check, worker error                            | `unknown`                        |

The exact accepted set is configurable per website via
`monitoring_configs.expected_status_codes`.
