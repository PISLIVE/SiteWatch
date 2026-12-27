# SiteWatch — AI Agent Guide

This file contains the operating rules for any AI coding agent (and human
contributor) working on this repository. It complements the sandbox
environment notes in the first section below.

## 1. Environment Configuration

- **Sandbox**: This application runs in an E2B sandbox environment
- **Preview Access**: The application preview is accessible to users via an E2B-exposed URL embedded within an iframe.

## 2. Development Server

- **Port**: The development server runs on port 4000
- **Default State**: The dev server is already running
- **Important**: Do NOT start the dev server unless explicitly requested by the user
- **If Starting**: kill any existing process on port 4000, then `bun run dev --port 4000`

## 3. Package Management

- **Package Manager**: `bun`
- **Install**: `bun install`
- **Scripts**: `bun run <script-name>`

## 4. Quality Checks

- **Typecheck**: `bun run typecheck` (required before finishing a task)
- **Lint**: `bun run lint`
- **Test**: `bun run test` (unit), `bun run test:integration`, `bun run test:e2e`
- **Build**: `bun run build` — only when explicitly requested

## 5. Agent Responsibilities

An agent working on SiteWatch is expected to act as architect, implementer,
security reviewer, tester and documenter. Minimum obligations per change:

1. Read the relevant docs in `docs/` before changing behaviour.
2. Implement the smallest change that fully solves the stated problem.
3. Keep security invariants intact (see `SECURITY.md`).
4. Add or update tests for new logic.
5. Update documentation to match reality.
6. Report what was done **and what was not done**. Never claim a test passed
   unless the command was executed and succeeded.

## 6. Development Workflow

Follow the phases in `docs/ARCHITECTURE.md`. Do not start a later phase before
the earlier phase's completion criteria are met.

For every task:

1. Inspect the repository (`git status`, read the relevant files).
2. Identify conflicts with existing functionality.
3. State a short plan before making broad structural changes.
4. Implement.
5. Verify: `bun run typecheck && bun run lint && bun run test`.
6. Update docs and `CHANGELOG.md`.
7. Report.

## 7. Coding Conventions

- **TypeScript strict mode** is already enabled. Never use `any` to silence a
  type error. Never add `// @ts-ignore` or `// @ts-expect-error` without a
  written justification comment.
- **Path alias** `@/*` → `src/*`.
- **Naming**: files in `kebab-case.ts`; React components `PascalCase.tsx`;
  API route folders `kebab-case`.
- **Server-only modules**: any file touching secrets, the database admin
  client or the admin connection string must start with `import "server-only";`.
- **Client components** must be prefixed `use client` and must never import
  server-only modules.
- **Zod** is the single source of truth for input validation. Validate at the
  boundary, not inside UI code.
- **Comments**: explain _why_, not _what_. Do not add comments restating code.
- **Formatting**: 2-space indent, single quotes omitted — match the existing
  file you are editing.

## 8. Architecture Rules

These are non-negotiable unless the agent explains why in writing first.

1. **Monitoring logic lives outside the request lifecycle.** No monitoring
   request may be triggered by a page load.
2. **The web app never performs privileged database work.** It uses the
   user-scoped client. Only the worker uses the admin/service-role client.
3. **All outbound HTTP goes through the SSRF-safe fetcher**
   (`src/lib/security/safe-fetch.ts`). Raw `fetch` to a user-supplied URL is
   forbidden outside that module and its tests.
4. **Provider-specific code lives behind an interface**: `EmailProvider`,
   `Scheduler`, `Database` access layer. Swapping Neon/Resend must not
   require rewriting business logic.
5. **Authorization is enforced server-side on every resource.** Hiding a
   button is not authorization.
6. **No secrets in the bundle.** Only `NEXT_PUBLIC_*` variables may reach the
   browser, and none of them may be secret.
7. **No new paid dependency** without explicit user approval.

## 9. Testing Requirements

- Every pure function in `src/lib/monitoring`, `src/lib/security` and
  `src/lib/validation` requires unit tests (Vitest).
- SSRF logic requires dedicated unit tests covering: loopback, RFC1918,
  link-local, IPv6 ULA, cloud metadata (169.254.169.254), decimal/octal/hex IP
  encodings, redirect-to-private, and DNS rebinding (resolve-then-revalidate).
- Every data-access function requires an RLS test proving a second user cannot
  read it.
- Every API route requires a test for: unauthenticated, wrong-owner and
  invalid-input cases.

## 10. Change Management

- Never overwrite working functionality without authorisation.
- Never remove a feature without a `CHANGELOG.md` entry explaining why.
- Breaking schema changes require a new numbered migration — never edit an
  applied migration.
- Ask before any destructive or irreversible action (dropping tables, sending
  real email, changing prod config).

## 11. Definition of Done

A task is done when:

- [ ] Code compiles under `bun run typecheck`
- [ ] Lint passes
- [ ] New/changed logic has tests, and the suite was executed
- [ ] Security invariants reviewed against `SECURITY.md`
- [ ] Docs updated
- [ ] `CHANGELOG.md` updated
- [ ] Final report states clearly what is done and what is not

## 12. Known Next.js 16 Notes

This project uses **Next.js 16**, which differs from earlier versions:

- `middleware.ts` is now **`proxy.ts`** (root or `src/`, one per project).
  Proxy is for optimistic checks only — real authorization belongs in the data
  access layer.
- `cookies()`, `headers()` and `params` are async.
- Route handlers live in `app/api/**/route.ts` and export `GET`/`POST`/etc.
- `next dev` regenerates the `nextjs-agent-rules` block at the bottom of this
  file; leave it in place.
- Consult `node_modules/next/dist/docs/` before writing unfamiliar API usage.
