# Restore Google Reader compatibility

## Problem

The API rejects bare stream contents even though the contract defaults it to the reading list. URL-form feed selectors can fall through to All, including in shared mutation code. Subscription edits and folder deletion can report success after dropping repeated targets. Other gaps include read-state filtering, starred ordering, the strict mark-all cutoff, unread-count caps, and batch hydration ordering.

[Compatibility contract](../02-greader-api.md) · [Google Reader handlers](../../apps/api/src/apps/greader.ts) · [Entry service](../../packages/core/src/services/entries.ts) · [Time codecs](../../packages/core/src/greader/time.ts) · [Conformance suite](../../apps/api/test/greader.conformance.test.ts)

## Scope

- Default bare contents to the reading list. Resolve supported URL-form feed selectors within the authenticated account and reject unsupported or unresolved mutation targets before writing.
- Preserve repeated subscription targets and titles and repeated folder tags. Return success only when the requested operations succeed under the documented contract.
- Match documented stream filters and published-time ordering, including Starred. Apply the strict nanosecond mark-all cutoff at the precision supported by stored timestamps. Keep unit conversion in the time codec.
- Honor the advertised unread-count maximum and documented hydration order. Confirm folder and aggregate unread counts and timestamps against the contract before changing their behavior.
- Keep web-only features and web reader sorting semantics on `/api/v1`. Update the compatibility document and conformance fixtures with the implementation.

## Acceptance

- Conformance tests cover bare and URL-form contents, unknown mutation targets, account isolation, and resulting state for every target in repeated-form writes.
- Tests cover filter combinations, starred sort, equality and fractional cutoff boundaries, count caps, and ordered hydration.
- Web API contract tests stay green. Complete the documented manual NetNewsWire checklist before releasing changes to this surface.

## Sequencing

Use the outbound transport change first if both are ready. The compatibility work is otherwise independent of ingest and web cleanup.
