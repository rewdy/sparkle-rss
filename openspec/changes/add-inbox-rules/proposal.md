# Proposal

## Why

Readers need a personal way to reduce recurring low-value posts without losing access to their subscriptions. An opt-out Inbox shaped by user-owned rules provides that focus while preserving complete All, Unread, and native-client views.

## What Changes

- Add an Inbox stream containing subscribed feed articles except those matching an enabled exclusion rule; feeds without rules remain included.
- Add a Rules sidebar section and named rule management with enable/disable, editing, deletion, and preview before saving.
- Support all/any conditions scoped to all feeds, selected feeds, or selected folders. Conditions cover title, original feed body, feed word count, author, article URL/domain, feed-body image presence, and stored thumbnail presence.
- Evaluate rules against existing and future entries, without changing read/star state or deleting content. Full-content extraction does not affect matching.
- Add “Filter articles like this…” to feed-entry actions to start a prefilled draft.
- Keep all functionality on the first-party API; Google Reader responses and unread totals retain existing semantics.

## Capabilities

### New Capabilities

- `inbox-rules`: User-owned exclusion rules, deterministic matching, preview, management, and the resulting web-only Inbox reading stream.

### Modified Capabilities

None. Existing home-view choices and channel-end coverage remain unchanged; Inbox follows the existing reader return policy without extending those features.

## Impact

Add forward-only DSQL-compatible persistence and core matching services; extend `/api/v1` with rule CRUD/preview and Inbox queries. Integrate web routes, sidebar, entry actions, List/Cards, React Query caches, and scoped mark-all-read. Update docs 03/05, roadmap, and decisions with implementation. No new AWS service or native-client API is required.

## Non-goals

Full-article fetching at ingest, AI classification, regex, publisher category ingestion, rule ordering, include overrides, automatic read/star actions, saved URL/image filtering, and adding Inbox to home-view settings are deferred.
