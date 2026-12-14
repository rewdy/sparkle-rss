# Require integration tests before deployment

**Status: implemented 2026-11-28.** The main-only deploy job now depends on the
same workflow's successful `verify` job, which runs the database-backed suite
against disposable Postgres. A failed or skipped verification prevents deploy,
including after a direct push to main. The deploy job no longer repeats tests.

## Problem

At review commit `e808ab3`, PR CI provisioned disposable Postgres and set
`TEST_DATABASE_URL`, but the separate deploy workflow ran the same test command
without either prerequisite. Vitest exited successfully with 111 skips,
including all Google Reader conformance tests.

[PR verification and deployment](../../.github/workflows/ci.yaml) · [Vitest discovery](../../vitest.config.ts) · [Local testing guide](../07-local-development.md)

## Scope

- Reuse database-backed verification across PR and deploy. Keep production changes dependent on that result, including when a qualifying commit reaches main directly.
- Keep local unit-only runs available. Make the deployment gate fail if its database prerequisite is absent or unusable, and make the expected suite execution visible.
- Update deployment and local testing docs to match the actual pipeline.

## Acceptance

- A missing URL, unavailable database, or failing integration test blocks deployment before production changes.
- A healthy gate discovers the API TypeScript suites and runs the Google Reader conformance suite against disposable Postgres.
- PR and deployment verification use the same lint, typecheck, and database-backed test requirements.

## Sequencing

Land before the application fixes so their regression tests protect deployment.
