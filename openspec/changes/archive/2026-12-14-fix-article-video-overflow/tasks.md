# Tasks

## 1. Reproduce and fix video sizing

- [x] 1.1 Use Playwright with a local reader fixture containing a 1280×720 video with explicit width and height, an intrinsically wide video using a nested source, and a small control video. At 320px and a desktop width, record the video and article body bounds and compare `scrollWidth` and `clientWidth` for the reader's ScrollArea viewport and the document. Reproduce overflow on the current styling with at least one wide fixture.
- [x] 1.2 Add the scoped article-body video sizing rule in `apps/web/src/styles.css`. If the ScrollArea content wrapper adopts its child's intrinsic width, bound that wrapper through the reader's local Mantine styles. Re-run the fixture and confirm that the video stays inside the body before and after metadata loads and during resize, the wide video scales proportionally, the small video keeps its size, and viewport and document widths show no video-induced overflow within one CSS pixel of rounding. Play and pause the local clip using its native controls.
- [x] 1.3 Document the sizing behavior and its scope in `docs/05-frontend.md`. Verify that the documentation matches the fixture results and the web-only implementation.

## 2. Verify reader integration

- [x] 2.1 Verify the same sizing in Original, Fetched article, and an off-feed Read Later URL article using retained fixture bodies. Confirm vertical scrolling, the desktop column, inline image controls, and the code block's own horizontal scrollbar still work. When authenticated access to the reported article is available, record its rendered tag and dimensions and repeat the overflow check against the fix using the local UI.
- [x] 2.2 Run the reader-pane and article-content Vitest suites, `pnpm lint`, `pnpm typecheck`, and `pnpm build:web`. Record browser results and the implemented behavior in `docs/06-roadmap.md` and `docs/decisions.md` with the implementation change.
