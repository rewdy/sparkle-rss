# Tasks

## 1. Persistence and deterministic matching

- [x] 1.1 Add user-owned inbox_rules schema and forward-only migration with user index; verify fresh and existing Postgres migrations, review DSQL statement compatibility against doc 03, and document the table/ownership/rollback in docs/03-data-model.md.
- [x] 1.2 Define versioned scope/condition types, validation limits, and the shared original-feed fact extractor/evaluator; verify pure fixtures for every operator, all/any, strict/inclusive word boundaries, Unicode segmentation, HTML normalization, missing values, URL domains, and independent image/thumbnail predicates.
- [x] 1.3 Add owned rule CRUD with target ownership validation and inert missing-target handling; verify core integration tests for cross-account access, invalid definitions, toggling, deletion, and folder/feed lifecycle. Document matching definitions and limits alongside the data model.

## 2. Inbox services and first-party contracts

- [x] 2.1 Implement batched query-time Inbox scanning with no-rule fast path and current subscription scope; verify core integration tests for historical/new entries, all/any exclusion, folder moves, extraction independence, image presence, ascending/descending cursors, tied timestamps, and long runs of excluded candidates.
- [x] 2.2 Add exact draft preview with bounded samples and Inbox unread counting using the same evaluator; verify counts include all stored matches, ignore other rules for preview, preserve state, and isolate accounts.
- [x] 2.3 Implement Inbox-scoped mark-all-read with captured rules/bounds and user-scoped included-ID updates; verify excluded entries and articles outside bounds remain unread, including partial failure/retry behavior and concurrent arrivals.
- [x] 2.4 Add `/api/v1` rule CRUD/preview and Inbox listing/count/bulk-read handling with validation and consistent errors; verify API integration tests for owned/foreign IDs, limits, cursor errors, disabled/no rules, and unchanged existing stream/unread contracts. Document routes and failure semantics in docs/05-frontend.md or linked feature documentation.

## 3. Rules management interface

- [x] 3.1 Add typed API client/React Query hooks and route-backed Rules list/new/edit surfaces; verify web tests for management, empty state, enabled state, unavailable targets, server failures, and cache refresh after successful mutations. Document routes/state ownership in docs/05-frontend.md.
- [x] 3.2 Build the Mantine rule editor with scope, all/any, all agreed fields/operators, validation, explicit exclusion action, and draft preview; verify web tests for condition editing, numeric boundaries, stale preview response handling, and retained inputs after failures.
- [x] 3.3 Add Filter articles like this to owned feed-entry actions with prefilled feed scope and editable suggestions; verify draft-only behavior, no save on opening, and availability from feed-backed reader entry points without offering it for standalone saved URLs or images.

## 4. Inbox reading interface

- [x] 4.1 Add Inbox to stream routing, conditional sidebar visibility, separate unread badge, and existing List/Cards/read-filter/sort controls; verify direct no-rule navigation, all-disabled behavior, pagination, and unchanged home-view preferences in web tests.
- [x] 4.2 Wire Inbox into reader origin/return, keyboard stepping, deep links, and scoped mark-all-read; verify web tests for return restoration, excluded gaps, end-of-pagination behavior without the specialized channel-end screen, and excluded unread preservation.
- [x] 4.3 Invalidate/reset Inbox pages and counts after rule edits, subscription changes, read actions, and relevant thumbnail changes; verify that optimistic article flags survive, stale cursor chains reset, and errors do not masquerade as an empty Inbox. Document refresh semantics in docs/05-frontend.md.

## 5. Integrated acceptance and handoff

- [x] 5.1 Run browser acceptance on desktop and 320px in light/dark: create from an article, preview, save, observe exclusion, edit/disable/delete, reload, switch accounts, and use keyboard navigation; verify accessible labels/focus and record observed results.
- [x] 5.2 Measure listing, exact preview, unread count, and bulk read on a representative retained-account fixture plus a mostly-excluded stress fixture; record entry/rule counts, query counts, and timings, and confirm completion within the deployed request timeout. Block release and revisit scan design if this fails; never report partial totals as complete.
- [x] 5.3 Run lint, workspace typecheck, unit/integration suites including unchanged Google Reader conformance, web build, and Lambda build; record results and verify the shared Google Reader stream contract has not expanded.
- [x] 5.4 Update roadmap Current state/backlog and docs/decisions.md with final implementation, accepted trade-offs, validation, and deployment status in the implementation commit; verify docs match shipped semantics and migration ordering.
