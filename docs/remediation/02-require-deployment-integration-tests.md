# Require integration tests before deployment

## Problem

PR CI provisions disposable Postgres and sets `TEST_DATABASE_URL`. The deploy workflow runs the same test command without either prerequisite. In the review at `e808ab3`, Vitest exited successfully with 111 skips when the variable was unset, including all Google Reader conformance tests.

[PR verification](../../.github/workflows/ci.yaml) · [Deploy workflow](../../.github/workflows/deploy.yaml) · [Vitest discovery](../../vitest.config.ts) · [Local testing guide](../07-local-development.md)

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
