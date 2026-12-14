# Proposal

## Why

An inline video can be wider than the article column and make the web reader scroll sideways. The reader already constrains inline images, while native video can still use the publisher's dimensions or its own intrinsic size.

## What Changes

- Fit native video to the available article width at mobile and desktop sizes while preserving its proportions and existing playback controls.
- Apply the same sizing to original feed content, fetched article content, and saved URL articles, including content already stored.
- Verify the fix in a real browser with both publisher-sized and intrinsically wide video.

## Capabilities

### New Capabilities

- `article-reader-media` defines responsive inline video behavior across web reader content sources.

### Modified Capabilities

None.

## Impact

The change is scoped to web reader layout in `apps/web`. Feed ingestion and fetched articles share an HTML sanitizer that already retains native video and discards iframes, including typical YouTube player embeds. Third-party iframe support is outside this proposal. API payloads, Google Reader compatibility, and stored content are outside the implementation scope.
