# Design

## Context

See proposal.md for motivation and specs/inbox-rules/spec.md for the contract. Entries already store user ID, feed ID, original HTML, author, URL, and timestamps. Extracted full HTML is separate and appears only through first-party projections. Thumbnails come from user-scoped article_splash media associations. Entry listing uses timestamp/ID keyset cursors; mark-all-read and counts currently query complete streams. Subscription folder membership is mutable. DSQL has no extensions, foreign keys, partial indexes, or multi-DDL transactions.

## Goals / Non-Goals

**Goals:** Deterministic matching for historical and new entries without per-user ingestion dependencies; preserve complete Google Reader queries; share one evaluator among preview, Inbox, counts, and bulk actions.

**Non-Goals:** Materialized exclusion flags, asynchronous rule rebuilds, bulk full-content extraction, or changes to existing home-view settings and channel-end eligibility.

## Decisions

### Rule persistence and validation

Add user-owned inbox_rules with UUID id, user_id, name, enabled, versioned definition JSONB, created_at, and updated_at; index user_id. Store discriminated scope and condition unions, not arbitrary expressions or executable SQL. Scope is all, feed IDs, or folder IDs; conditions are a nonempty flat array and mode is all/any. Version 1 has only exclude action. Validate all inputs at the API boundary and core boundary, including owned targets at save time. Previously saved missing target references may be retained to allow enabling/disabling and editing; newly selected unavailable targets are rejected. Foreign rule access returns 404; foreign targets return generic validation failure. Missing historical targets remain inert, never convert to all scope. Keep references after deletion to show unavailable targets.

Proposed defensive limits: 100 rules/account, 20 conditions/rule, 100 selected targets, 100-character name, 500-character text operand, and 50 word operands/condition. Exceeding these produces validation feedback. JSONB avoids a separate schema for every predicate; normalized condition rows would add joins without a first-release query advantage.

### One pure matching policy

Use a TypeScript evaluator on original entry facts. Normalize body with DOM parsing consistent with content-policy.ts: remove script/style/noscript/template, separate block boundaries, decode entities, normalize Unicode NFC, collapse whitespace, and lowercase for case-insensitive comparison. Use Intl.Segmenter with a fixed `en` locale and isWordLike for word count and whole-word operands. Exact phrase means contiguous normalized text; author contains and URL contains mean literal substrings, with case ignored. A negative contains condition negates its complete any/all/phrase predicate. Empty text has no words; negative text conditions can match empty text. Missing author is trimmed empty text. URL conditions require a valid HTTP(S) URL; normalize domain operands through hostname validation and compare exactly, preserving subdomain distinctions.

Feed-body images require an img with an HTTP(S) src resolved against the stored article URL where needed, without fetching; this is deliberately different from successful stored-thumbnail detection and does not promise editorial-image quality. Do not include fetched HTML or feed icons. Extract facts once per candidate during a request. Pure fixtures define Unicode, punctuation, apostrophe, markup, missing-value, and boundary behavior before service wiring.

### Query-time evaluation for the initial deployment

Read the user's enabled rules and current subscription scopes once per request, then scan owned entries in bounded keyset batches, loading splash existence in batches. Evaluate in TypeScript and collect included entries until a visible page plus one lookahead is available or the underlying stream is exhausted. Return the cursor of the last delivered included entry; unreturned lookahead must remain available. An empty intermediate raw page or excluded batch is not exhaustion. With no enabled rules, delegate directly to normal entry listing.

This favors one evaluator and immediate retroactivity over compiling HTML normalization/Unicode segmentation into DSQL SQL. Never filter only the page the existing endpoint returns. Do not add Inbox to the shared Google Reader StreamSelector; provide a first-party Inbox service wrapping owned entry scans. Existing cursor sort behavior is retained; changing rules between pages has normal live-stream membership semantics, not snapshot isolation. Rule saves invalidate the client cursor chain and reload from the beginning.

Preview scans all owned entries using the unsaved draft alone, returns an exact total and at most 20 newest samples, and writes nothing. Inbox unread count uses the same exclusion predicate over unread candidates. Inbox mark-all-read scans included entries within a captured upper bound and performs user-scoped batched updates on those IDs, never delegates to unfiltered mark-all-read. Capture rules/subscriptions at the start of each operation; concurrent rule edits take effect on subsequent operations. Counts and previews can be expensive, so avoid per-row DB requests and make preview explicitly requested in the UI. On request failure, surface retry rather than partial totals, a false empty stream, or fallback bulk writes.

### First-party endpoints and web state

Proposed `/api/v1/rules` GET/POST, `/rules/:id` PUT/DELETE, and `/rules/preview` POST support management and drafts. PUT updates enabled along with the full definition. `GET /entries?stream=inbox`, `POST /entries/mark-all-read` with inbox, and a separate `GET /inbox/unread-count` expose reading behavior. Validate Inbox only on first-party routes. Use existing response envelopes, AppError mapping, and authentication.

Add /inbox and /rules routes plus route-backed new/edit rule surfaces. Inbox uses the existing List/Cards and reader origin/return machinery; it does not gain the specialized Today/Unread/All channel-end screen. Keep the existing home settings enum. Show Inbox in Streams once any rule exists, including disabled rules; direct /inbox remains valid without rules. Show a Rules management section independently so the first rule is discoverable. Article action opens an unsaved draft with feed scope prefilled and selectable suggestions from title/author; do not silently enable broad title conditions.

React Query owns rule lists, previews, Inbox entries, and count; component state or jotai owns unsaved UI state. Successful saves/deletes/toggles reset Inbox queries and counts. Read/star changes preserve optimistic state and refresh applicable Inbox queries/counts. Subscription moves/deletions and splash association changes invalidate Inbox membership. Other devices refresh through ordinary query refresh/reload. Editor shows the explicit action, all/any mode, scope, field/operator controls, draft preview, pending state, and validation errors; failed save preserves inputs. Use Mantine theme components and responsive keyboard-accessible controls.

## Risks / Trade-offs

- Query-time scans cost O(entries × applicable conditions), particularly for counts and mostly excluded feeds -> batch reads, reuse facts, no-rule fast path, limits, and representative scan acceptance. If representative account sizes cannot complete within the API timeout, stop release and redesign materialized facts/evaluation; do not ship partial results as exact results.
- Feed excerpts may hide long publisher posts -> label Feed word count and Feed body explicitly; extraction never silently changes policy.
- Image markup can include trackers, and missing thumbnails can reflect ingest failure -> present separate labels and explain their definitions.
- Live changes can alter membership between cursor requests -> reset pagination after local edits and document ordinary live-stream semantics.
- Missing targets can make rules ineffective -> show unavailable-target feedback and retain editable definitions.

## Migration Plan

1. Add inbox_rules with forward-only DSQL-compatible statements; use the migration authoring checklist and verify DSQL DDL compatibility separately from Postgres integration tests.
2. Deploy additive migrations before publishing APIs and web assets. Historical entries need no backfill because matching derives from stored original content.
3. Verify account isolation, native-client conformance, first-party preview/pagination/bulk reads, and representative performance before rollout.
4. Roll back application assets if necessary while retaining additive table/data; do not drop/recreate DSQL objects. Existing streams continue without rule integration.
