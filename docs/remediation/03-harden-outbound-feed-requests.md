# Harden outbound feed and image requests

## Problem

Web and Google Reader feed discovery, scheduled refresh, and automatic image selection bypass the public-destination safeguards used by full-article and saved-image requests. Several paths buffer an entire response before checking its size. The article extractor and the lower-level HTTP transport also import each other.

[Google Reader discovery](../../packages/core/src/feed/discover.ts) · [Web discovery](../../packages/core/src/feed/discover-web.ts) · [Feed refresh](../../packages/core/src/feed/fetch-feed.ts) · [Image selection](../../packages/core/src/feed/article-image.ts) · [Public transport](../../packages/core/src/article/public-request.ts)

## Scope

- Reuse the public-request transport across these server-side callers. Move address validation and resolver types below the extractor and transport to remove the import cycle.
- Enforce public destinations for the actual connection and every redirect. Apply byte limits while reading the body and give each operation a total deadline, including discovery's fallback path.
- Preserve web discovery fallback, Google Reader single-page discovery, conditional refresh, and best-effort image selection behavior.

## Acceptance

- Defensive transport tests verify destination enforcement across redirects and cancellation at byte and time limits.
- Fixture tests preserve ordinary feed and image responses, discovery error mapping, and conditional fetch behavior.
- Both API surfaces pass their existing contract suites.

## Sequencing

Land before the Google Reader compatibility change. The ingestion change owns the separate invocation-wide image budget and persistence order.
