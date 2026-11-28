# Fix ingestion retries and unsubscribe consistency

## Problem

The worker snapshots subscribers before writing entries. Unsubscribe deletes entries and membership separately, so overlapping fanout can recreate entries. The worker also reports per-record failures without an SQS event-source setting that honors the response. Serial image probes run before text persistence and parse image candidates twice. Local refresh imports the Lambda worker, completing a cycle through API services.

[Ingest service](../../packages/core/src/services/ingest.ts) · [Subscriptions](../../packages/core/src/services/subscriptions.ts) · [Worker](../../apps/api/src/entries/worker-lambda.ts) · [Local refresh](../../apps/api/src/refresh.ts) · [Event source mapping](../../tf/modules/ingest/main.tf)

## Scope

- Coordinate subscription removal and fanout with a DSQL-compatible membership guard. Design for removal followed by resubscription and for consistent entry and media cleanup.
- Enable partial batch failure reporting. Keep publisher errors that successfully persist feed backoff distinct from failed processing or persistence that should retry.
- Persist text before best-effort image work. Bound enrichment by the invocation budget and reuse the candidate list while preserving candidate priority and counts.
- Extract shared feed processing from the Lambda adapter and wire local refresh and Lambda through their respective entry points.

## Acceptance

- A controlled interleaving test shows stale fanout cannot recreate entries on unsubscribe or write into a later subscription.
- A mixed batch reports only failed records for retry. Successfully recorded feed backoff retains its intended behavior.
- Slow or skipped image work leaves article text available. Local refresh and the queue worker both exercise the shared path.

## Sequencing

Proceed after the deployment gate. If the outbound transport lands first, build on its per-request limits when adding the invocation-wide budget.
