# Verify DSQL migrations and scope runtime access

## Problem

The DSQL migrator journals a migration after submitting asynchronous index creation, before confirming the index is usable. Retry handling can accept an existing index without validating its definition or status. The runtime API and ingest Lambdas have `DbConnectAdmin` and connect as the admin user.

[DSQL migrator](../../packages/db/src/dsql-migrator.ts) · [Database client](../../packages/db/src/client.ts) · [API IAM](../../tf/modules/api/main.tf) · [Ingest IAM](../../tf/modules/ingest/main.tf) · [Migration checklist](../03-data-model.md#checklist-for-the-next-migration)

## Scope

- Wait for async index jobs to complete before journaling success. On retry, verify the existing index's definition and validity. Preserve applied migration checksums and keep recovery forward-only.
- Provision least-privilege database identities before switching runtime credentials. Keep migration admin access separate and scope API, worker, and orchestrator grants to their access patterns.
- Keep the migrator fix and role rollout independently reversible. Review the pool's concurrent initialization and rotation during the client change. Treat repeated pool shutdown as an observation until a supported concurrent caller and failure are established.

## Acceptance

- Tests distinguish successful, failed, and interrupted index builds, including recovery with a matching valid index and rejection of an invalid or mismatched one.
- A designated non-production DSQL environment verifies fresh migration and interrupted recovery. Mocked tests and Postgres remain useful for regression checks.
- API and ingest operations work with scoped database identities. Runtime identities cannot perform migrations, and rollback preserves the migration identity.

## Sequencing

Validate migration completion and recovery before changing production runtime credentials. Provision grants before switching clients.
