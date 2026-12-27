# SiteWatch — Contributing

## 1. Getting set up

```bash
bun install
cp .env.example .env.local
bun run dev --port 4000
bun run worker        # in a second terminal
```

Read `AGENTS.md` (agent rules), `SECURITY.md` (invariants) and
`docs/ARCHITECTURE.md` (module boundaries) before your first change.

## 2. Branches

```
main              production-ready
feat/<slug>       new feature
fix/<slug>        bug fix
chore/<slug>      tooling, deps, docs
```

Branch from an up-to-date `main`. Keep branches short-lived.

## 3. Commits

[Conventional Commits](https://www.conventionalcommits.org/):

```
feat(monitoring): add SSL expiry warning detection
fix(security): reject decimal-encoded loopback IPs
docs(database): document retention policy
```

Rules:

- One logical change per commit.
- The subject is imperative, ≤ 72 chars, no trailing period.
- The body explains **why**, not what the diff already shows.
- Reference the phase or issue: `Refs: #42`.

## 4. Pull requests

A PR must include:

- [ ] `bun run typecheck` passes
- [ ] `bun run lint` passes
- [ ] `bun run test` passes (new logic has tests)
- [ ] `bun run test:integration` passes when data access changed
- [ ] `bun run test:e2e` passes when a user journey changed
- [ ] `SECURITY.md` reviewed — is any new outbound request, auth check or
      secret involved?
- [ ] Docs updated (`docs/`, `README.md`, `.env.example`)
- [ ] `CHANGELOG.md` updated under `[Unreleased]`
- [ ] No secrets, `.env` files or database dumps in the diff

## 5. Code review focus

Reviewers check, in order:

1. **Security** — is user input validated at the boundary? Is ownership
   enforced server-side? Does any new code perform outbound HTTP outside
   `src/lib/security/safe-fetch.ts`?
2. **Correctness** — are failure paths handled (timeouts, partial data, null)?
3. **Tests** — does a new test actually assert the behaviour, or just run the
   code?
4. **Docs** — does the documentation still match the code?

## 6. Definition of done

A change is done when the checklist above is complete **and** the verification
commands were actually executed. Report exactly what ran and what failed.

## 7. Security issues

Do not open a public issue for a vulnerability. Follow the reporting process in
`SECURITY.md` §11.

## 8. Dependencies

- New dependencies require a written reason and must be free.
- No paid SDK, no telemetry SDK, no API that requires a paid plan.
- Run `bun audit` and review the changelog of anything added.
- Prefer the platform: Node's `fetch`, `node:dns`, `node:tls` cover the
  monitoring needs without extra libraries.

## 9. Database changes

- New migration file: `supabase/migrations/NNNN_short_description.sql`.
- Never edit an applied migration.
- Add RLS policies and indexes in the same migration.
- Include the corresponding RLS test.

## 10. Style

- TypeScript strict. No `any`, no `@ts-ignore` without a written reason.
- `@/` alias for `src/`.
- `kebab-case.ts` for modules, `PascalCase.tsx` for components.
- Server-only modules start with `import "server-only";`.
- Zod at the boundary; no ad-hoc validation in UI code.
- Comments explain _why_.
