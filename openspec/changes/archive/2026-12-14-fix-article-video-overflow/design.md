# Design

## Context

`ReaderPane.tsx` injects sanitized HTML into `.reading-content` in both the tabbed and untabbed paths. Saved URL and feed-backed Read Later items also use this component. The current sizing rule in `apps/web/src/styles.css` applies to images. The sanitizer in `packages/core/src/feed/sanitize.ts` retains native video, nested sources, and video width and height attributes. The exact markup in the reported production article has yet to be inspected.

## Goals / Non-Goals

- Use the shared article-body styling so older stored HTML and both rendering paths get the same fix.
- Preserve native playback and the publisher's existing media markup. Provider-specific player rendering and changes to the shared HTML sanitizer are outside the design scope.

## Decisions

1. Add a scoped rule for `.reading-content video` alongside the image sizing rule. Start with `max-width: 100%` and `height: auto` so the video can shrink with the column and keep its aspect ratio. The max-width cap lets smaller videos keep their usual width. Mantine theme props apply to React components, and the video is a descendant of raw HTML. Rewriting attributes in React or during ingestion would add processing and make reuse of stored HTML more complicated.
2. Verify the width of the containing block. Mantine's ScrollArea content wrapper uses table layout, which can size to wide children. If the browser fixture shows that behavior, make the reader's ScrollArea content wrapper use a viewport-width block through its local `styles.content` API and retain the centered Stack's width cap and padding. Hiding horizontal overflow on the pane could clip playback controls and would leave the video oversized.
3. Use local browser fixtures for geometry and playback. The existing reader component tests run in jsdom, which can verify markup but cannot establish rendered dimensions. A small locally served clip with known dimensions and a second fixture with explicit HTML dimensions make the checks independent of third-party playback and production login.

## Risks / Trade-offs

- Metadata can change the intrinsic video size after first paint. Measure the reader before and after metadata loads, and repeat after a viewport resize.
- A change to the ScrollArea content wrapper also affects nearby article elements. If the wrapper needs adjustment, check vertical scrolling, the centered desktop column, inline image controls, and the local scrollbar for long code blocks.
- The production example may contain different markup from the fixture. If it is available during acceptance, record the actual rendered tag and its dimensions alongside the fixture results.

## Migration Plan

Ship through the normal web deployment. Reverting the reader styling change restores the previous layout.
