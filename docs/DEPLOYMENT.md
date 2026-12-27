# SiteWatch — Deployment

## 1. Environment matrix

| Environment   | Purpose           | DB                                               | Email                 | Worker                    |
| ------------- | ----------------- | ------------------------------------------------ | --------------------- | ------------------------- |
| `development` | Local development | Neon dev branch (or local Docker Postgres)       | `EMAIL_DISABLED=true` | `bun run worker` locally  |
| `test`        | Automated tests   | Ephemeral / test schema                          | disabled              | in-process test scheduler |
| `beta`        | Free beta         | Neon free tier                                   | Resend free tier      | always-on free host       |
| `production`  | Paid launch       | Managed Postgres w/ pooling                      | Resend / SES          | dedicated worker hosts    |

Each environment has its own `.env` file and its own database (use a Neon
branch per environment). Never point two environments at the same database.

## 2. Build and verify

```bash
bun install
bun run typecheck
bun run lint
bun run test
bun run build       # only when deploying
```

The build must pass with `typescript.ignoreBuildErrors` and
`eslint.ignoreDuringBuilds` **disabled** in CI. Those flags exist only for
sandbox previews and must not ship.

## 3. Web application

### Vercel (free beta / production)

1. Import the repository.
2. Add every environment variable from `.env.example` to the project's
   Environment Variables — split by _Preview_ and _Production_.
3. `DATABASE_ADMIN_URL` is **not** needed by the web app; omit it unless the
   worker runs on Vercel (it does not). The web app connects with
   `DATABASE_URL` only, and that role must not have `BYPASSRLS`.
4. Set `APP_URL` and `BETTER_AUTH_URL` to the production domain. The app
   derives the origin from the request in development, but production must be
   explicit so auth callbacks and email links are correct.
5. Deploy. The build command is `bun run build`; the output is the default
   Next.js build.

### Container

```dockerfile
FROM oven/bun:1 AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

FROM oven/bun:1 AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN bun run build

FROM oven/bun:1 AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
EXPOSE 3000
CMD ["bun", "run", "start"]
```

The container runs the **web app only**. The worker image is separate (below).

## 4. Monitoring worker

The worker must run continuously. It is deliberately **not** a serverless
function.

| Option                               | Cost       | Notes                                                      |
| ------------------------------------ | ---------- | ---------------------------------------------------------- |
| Local machine / always-on home box   | free       | Fine for the beta and for development                      |
| Fly.io free allowance                | free tier  | `fly deploy` with a process group; simplest managed option |
| Railway free credit                  | limited    | Good for short-lived trials                                |
| Small VPS (Hetzner/Oracle free tier) | free–cheap | Production-capable                                         |
| Kubernetes / container platform      | paid       | Phase 12                                                   |

Worker requirements:

- `DATABASE_ADMIN_URL` — the worker needs the privileged role that owns the
  schema.
- `RESEND_API_KEY` and `EMAIL_FROM` — unless `EMAIL_DISABLED=true`.
- `APP_URL` / `INTERNAL_API_SECRET` — for the heartbeat endpoint.
- A process manager (systemd, Docker `restart: unless-stopped`, or a
  supervisor) so the worker restarts after a crash.

Example systemd unit:

```ini
[Unit]
Description=SiteWatch monitoring worker
After=network-online.target

[Service]
Type=simple
User=sitewatch
WorkingDirectory=/opt/sitewatch
EnvironmentFile=/opt/sitewatch/.env
ExecStart=/usr/local/bin/bun run worker
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

### Free-tier limitation (documented)

Serverless platforms (Vercel, Netlify) invoke cron functions at most about
once per minute, with execution time caps and no guarantee of exact schedule.
A monitoring product that runs on that platform would silently miss checks.
SiteWatch therefore runs the worker on an always-on host and reports a
"monitoring engine last seen" heartbeat so gaps are visible rather than
hidden.

## 5. Database migrations

```bash
bun run db:generate   # after changing the Drizzle schema
bun run db:migrate    # apply pending migrations (uses DATABASE_ADMIN_URL)
```

Rules:

- Migrations are forward-only and numbered.
- Never edit an applied migration.
- Back up before running a destructive migration (see §7).

## 6. Observability and alerting

- Structured JSON logs from the worker (`stdout`), shipped by the host.
- Worker heartbeat row; alert if the heartbeat is older than
  `3 × MONITOR_TICK_SECONDS`.
- Database storage monitor: alert when `monitoring_checks` grows beyond the
  expected size for the plan mix.
- Email send failures: alert when the failure rate exceeds 5% over 15 min.

## 7. Backup and restore

- Neon free tier: point-in-time restore and branch history are available in
  the console; export a logical backup (`pg_dump`) to external storage
  weekly.
- Self-hosted Postgres: `pg_dump` on a schedule, retained 30 days.
- Restore drill (quarterly):
  1. Provision a scratch database.
  2. `pg_restore` / SQL editor import.
  3. Apply migrations forward.
  4. Verify row counts against `audit_logs` totals.

Backups contain user data — encrypt them and restrict access.

## 8. Release process

1. Merge to `main` → CI runs typecheck, lint, unit, integration, build.
2. Tag the release (`v0.1.0`) → `CHANGELOG.md` updated in the same PR.
3. Deploy the web app.
4. Apply migrations **before** deploying code that depends on them.
5. Restart the worker.
6. Verify: sign in, add a site, observe one check cycle, confirm a heartbeat.

## 9. Rollback

- Web app: redeploy the previous tag (Vercel instant rollback, or
  `docker pull` the previous image).
- Migrations: forward-only, so roll back the _code_, not the schema. Write
  compensating migrations for anything destructive.
- Worker: restart on the previous tag.

## 10. Security checklist before production

- [ ] `DATABASE_ADMIN_URL` present only in worker/server env
- [ ] `DATABASE_URL` role has `NOBYPASSRLS` (verify with `rolbypassrls`)
- [ ] `NEXT_PUBLIC_*` contains no secret
- [ ] `APP_URL` and `BETTER_AUTH_URL` are the production origin
- [ ] `BETTER_AUTH_SECRET` is set and is not the development value
- [ ] Rate limits enabled
- [ ] Security headers (CSP, `X-Frame-Options`, `Referrer-Policy`) set
- [ ] SMTP/domain verified in Resend with SPF + DKIM
- [ ] Backups running and a restore has been tested
- [ ] Worker heartbeat monitored
- [ ] `EMAIL_DISABLED` is `false` in production
- [ ] `next.config.ts` build flags (`ignoreBuildErrors`, `ignoreDuringBuilds`)
      removed before shipping
