# Fix concurrent web writes and remove dead code

## Problem

Settings saves shallow-merge from a previously read copy and replace the full JSON value, so overlapping saves can lose a preference. Read and star mutations restore whole cached pages on failure and can erase a separate successful update from the UI. The review also found unused helpers and duplicated entries query options.

[Settings service](../../packages/core/src/services/settings.ts) · [Optimistic mutations](../../apps/web/src/lib/mutations.ts) · [Shell query](../../apps/web/src/pages/Shell.tsx) · [Stream query](../../apps/web/src/components/StreamInner.tsx)

## Scope

- Preserve independent settings patches with an atomic update supported by DSQL or a versioned compare-and-set retry. Keep the existing patch and response contract.
- Limit rollback to affected entry fields with ordering protection, or reconcile with the server so a failed optimistic write cannot erase a separate success. Cover paginated and individual-entry caches.
- Share the entries query options while preserving route-specific enablement, pagination, and the media-aware cache lifetime.
- Remove the unused `useFeedTitles` hook, the obsolete spike credential configuration and test scaffolding, and `isLongItemId` after checking callers and its internal package export. Keep the active `useSubscriptionMap`.
- Treat the short-body classifier duplication as a separate cleanup candidate. Browser and server consumers classify different content, so preserve each input rule and existing parity fixtures if extracting shared policy.

[Feed title helpers](../../apps/web/src/lib/feed-titles.ts) · [Spike configuration](../../apps/api/src/env.ts) · [Item ID helpers](../../packages/core/src/greader/id.ts) · [Server short-body policy](../../packages/core/src/article/content-policy.ts) · [Web short-body policy](../../apps/web/src/lib/short-body.ts)

## Acceptance

- Overlapping disjoint settings patches both persist for the account.
- A failed read or star mutation alongside a successful one leaves the successful state visible in list and detail views.
- Stream pagination and expiring image refresh behavior remain covered. A caller and export search verifies each removal.

## Sequencing

This change can proceed independently after the deployment gate. The settings and cache fixes can land separately from the cleanup.
