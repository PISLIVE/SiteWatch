# Changelog

All notable changes to SiteWatch are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Versions use [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Project foundation and documentation set:
  - `PROJECT.md` — product overview, goals, features, audience, business model,
    roadmap, stack.
  - `AGENTS.md` — agent responsibilities, workflow, conventions, architecture
    rules, testing requirements, definition of done.
  - `SECURITY.md` — threat model (12 threats), SSRF control specification,
    auth/authorization rules, RLS expectations, secrets policy, retention
    table, security testing checklist.
  - `README.md` — install, environment setup, run, test, deployment overview.
  - `.env.example` — every environment variable with purpose and safe
    placeholder values.
  - `docs/ARCHITECTURE.md` — system design, module boundaries, request flow,
    12-phase roadmap with completion criteria, architectural risks.
  - `docs/DATABASE.md` — entity model, ER diagram (Mermaid), table reference,
    RLS policy matrix, indexes, retention.
  - `docs/API.md` — endpoint reference, authentication, error format, rate
    limits, status-code semantics.
  - `docs/MONITORING_ENGINE.md` — checker pipeline, status classification,
    failure/recovery confirmation, incident lifecycle, worker responsibilities.
  - `docs/DEPLOYMENT.md` — environment matrix, worker hosting options, runbook,
    backup/restore, free-tier limitations.
  - `docs/TESTING.md` — test pyramid, unit/integration/E2E/security matrices.
  - `docs/SCALABILITY.md` — scaling stages, bottlenecks, queue migration path.
  - `docs/CONTRIBUTING.md` — branching, commit format, review checklist.

### Changed

- `AGENTS.md` extended with SiteWatch-specific agent rules while preserving the
  sandbox environment configuration section.
- Tooling made verifiable so the "definition of done" checks can actually run:
  - `eslint.config.mjs` migrated from `FlatCompat` to the native flat config
    exported by `eslint-config-next` (the previous form crashed on ESLint 10).
  - ESLint downgraded to `9.39.x` — `eslint-plugin-react@7` uses a context API
    that ESLint 10 removed, which made `eslint .` fail on every file.
  - `src/hooks/use-mobile.ts` rewritten with `useSyncExternalStore` (removes
    the synchronous `setState` in an effect).
  - `tailwind.config.ts` now uses an ESM import instead of `require()`.
  - Vendored `src/components/ui/**` (shadcn) is exempted from the two React
    Compiler rules it predates: `react-hooks/set-state-in-effect` and
    `react-hooks/purity`.
  - Added `vitest` + `@vitest/coverage-v8`, `vitest.config.ts`, `prettier` with
    `.prettierrc.json` / `.prettierignore`.
  - `package.json` renamed to `sitewatch` and extended with the `lint`,
    `format`, `test`, `test:integration`, `test:watch`, `test:coverage` and
    `worker` scripts.
- `docs/TESTING.md` script list now matches `package.json`.

## [0.1.0] — Unreleased

Initial project scaffold (Next.js 16, TypeScript strict, Tailwind v4,
shadcn/ui, ESLint, Prettier). No product features implemented yet.
