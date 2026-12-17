# 06 — Roadmap

Phases are ordered by dependency and risk retirement, not by calendar. Each phase has
explicit exit criteria — do not start the next phase until they pass.

## Current state (updated 2026-12-17)

### Inbox rules (2026-12-17)

User-owned rules now shape an opt-out web Inbox. Rules support feed/folder scope,
all/any conditions, title/body text, original feed word count, author, URL/domain,
body images, and stored thumbnails. Draft preview, editing/toggling/deletion, and
Filter articles like this… are available. All/Unread and Google Reader retain
complete membership. Historical entries need no backfill; query-time scans share
a matcher across Inbox, counts, preview, and scoped bulk reads.

All 579 tests pass, including 15 Google Reader conformance tests. Lint, workspace
typecheck, web/Lambda builds, strict OpenSpec validation, and desktop/320px
Chromium acceptance in light/dark pass. Browser checks used an isolated database
and verified a second account's rule isolation. Local 3,000-entry scans completed
in 3–179 ms (7–50 queries), including a 99% exclusion fixture. DSQL DDL syntax and
ASYNC rewriting were reviewed/tested; live DSQL execution and deployment remain
for the normal reviewed pipeline. OpenSpec `add-inbox-rules` is implemented and
ready for PR review; no production deployment was performed.


Core service integration suites now live in `packages/core/test`. The database
package no longer depends on core, so plain `pnpm typecheck` can order the workspace
tasks. The `ci.yaml` workflow runs verification on pull requests and main pushes;
its main-only deploy job depends on verification and consumes its Lambda artifact.
The Terraform plan is required and visible in the PR check summary.
The live plan uses `pull_request`; the required check fails for a PR from
another repository because it cannot assume this repository's AWS plan role.

### Responsive article video (2026-12-14)

Native video now fits the web reader column. In local Chromium at 320px and
1440px, the reader's horizontal scroll width matched its viewport after the fix
(previously 1296px and 1654px). The fixture covered declared dimensions, intrinsic
size after metadata, native play/pause, Original and Fetched article tabs, and
a saved URL article. All 37 targeted tests, lint, typecheck, and web build passed.
OpenSpec `2026-12-14-fix-article-video-overflow` is archived and the
`article-reader-media` spec is synced. Production verification and deployment
are pending.

### Configurable home (2026-11-27)

Settings lets each account choose All, Unread, or Today as its home view. The
selected stream moves to the top of the sidebar, and the logo and ordinary sign-in
reach it through `/`. Existing accounts default to All. Desktop and 320px browser
checks against local Postgres covered save and reload, account isolation, sidebar
order, direct stream links, and browser Back. All 547 tests passed, including
Google Reader conformance. Lint, workspace typecheck, and the web build passed.
OpenSpec `2026-11-27-configurable-home-view` is archived with the reader navigation
spec synced.

### Channel end view (2026-11-27)

Today, Unread, and All now show **You’re at the end!** when the reader advances past
the last article. Next and j load remaining cursor pages and offer retry on failure.
The return link restores the originating List or Cards view. Chromium fixtures
verified keyboard focus, scroll restoration, and history at desktop and 320px widths
in light and dark themes. All 545 tests pass against Docker Postgres, including
Google Reader conformance. Lint, package typechecks, and the web build pass.
The typecheck used `pnpm_config_ignore_workspace_cycles=true` for the existing
core/db workspace cycle. User acceptance passed. OpenSpec
`2026-11-27-add-channel-end-view` is archived with the reader-navigation spec synced.

### Swipe removal (2026-11-27)

The web reader offers List and Cards. Existing Swipe preferences migrate to List, and
old story links and browser history entries resolve to their parent streams with the
applicable filter and sort. All 533 tests pass against Docker Postgres, including
Google Reader conformance. Lint, package typechecks, and the web build pass.
Chromium acceptance covers the mobile selector, List and Cards pagination and
reader return, and legacy history. OpenSpec `2026-11-27-remove-swipe-view` is
archived with the main specs synced.

LAN dev testing also uncovered a pre-existing `crypto.randomUUID` dependency that
prevented article clicks over HTTP network addresses. Reader history IDs now use
`crypto.getRandomValues`; localhost and LAN click navigation are verified together.


OpenSpec `2026-11-20-disable-feed-article-fetching` is archived with main specs
synced; user acceptance passed and release `126b340` is deployed. Implemented: DSQL-safe nullable
subscription preference, owned fetch admission/projection, Edit feed toggle, and the
short-body publisher link. All 517 tests pass against Docker Postgres, including
unchanged Google Reader conformance; lint, typecheck, and web/Lambda builds pass.
Headless Chromium acceptance covers opt-out/reload/re-enable, Saved/Read Later,
light/dark with an alternate accent, and mobile touch. Feed editor portal clicks
are isolated from sidebar navigation. [Production deployment](https://github.com/rewdy/sparkle-rss/actions/runs/44768874750)
succeeded, including migration 0007 before Lambda update; live shell/new UI bundle
returned HTTP 200 and contained both feature controls.


The main app now reuses the public site's favicon artwork for SVG/ICO browser icons,
an Apple touch icon, and standard/maskable home-screen icons with a web manifest.
Lint and the web build pass; no production deployment in this session. The offline
shell remains deferred.

Subscribe bookmarklet is implemented locally: Settings installation, authenticated
popup discovery and confirmation with custom title/folder, and RSSFinder recovery in
both subscription flows. Web discovery tries the supplied page, then its original
origin root within one 20-second deadline; Google Reader discovery is unchanged.
Signed-out activation resumes the popup after sign-in with nested URL parameters intact.
All 473 tests, lint, typecheck, web/Lambda builds, and fixture browser acceptance pass.
OpenSpec `2026-11-07-add-subscribe-bookmarklet` is archived with specs synced. No production
deployment in this session; shared outbound-fetch hardening remains separate work.

The sidebar filter interaction test now selects the labeled `filter` button by its
accessible name after the switch from an icon-only action. Unread-only behavior
is unchanged. All 426 tests pass against local Postgres; see `decisions.md`
(2026-11-05).

Appearance settings now persist the accent preset to `user_settings` and survive reload:
the jotai provider had been given no store, so fetched settings never reached the UI (a
preset only appeared on the load after it was saved), a hand-written preset allowlist had
dropped the sixth preset, and a mirrored `colorScheme` key let a stale server value undo
the device's light/dark choice. Web-only fix; see `decisions.md` (2026-11-05). No
production deployment in this session.

Reader navigation now treats article browsing as one history session: Back/Escape
returns to its originating stream surface and Forward reopens the final article.
Implementation and acceptance are archived in OpenSpec
`2026-11-02-consistent-reader-back` with the reader-navigation spec synced.
No production deployment in this session.

Deploy 40684982812 failed on migration 0005's inline DEFAULT/NOT NULL admission
columns after eight nullable entry columns committed. A local recovery fix retains
the original checksum, resumes verified nullable additions, sets defaults separately,
and handles existing NULL admission state. Forward migration 0006 aligns Postgres.
Production retry is pending; the failure occurred before Lambda publication.

Full-content on-demand and automatic-on-reader-open implementation is local;
automatic fetching is restricted to original feed text below a named 500-character
threshold. Longer bodies show the original feed directly with no tabs or fetch
controls.
Reader content uses outline Fetched article/Original tabs with an immediate
loading indicator to prevent feed-body flashes.
Verification/release gates are tracked in OpenSpec `fetch-full-article-on-open`.
Final full regression: 371 tests pass; lint and web/Lambda builds pass.
No production deployment in this session.

List now uses the former Feed thumbnail layout; the separate Feed choice is removed.
Cards adds a distinct date-grouped 3/2/1-column grid with themed image placeholders;
At that release, Swipe retained its full-screen experience. Legacy local Feed preferences migrate
to List. All 141 web tests, typecheck, lint, and web build pass, with fixture-backed
browser checks for breakpoints, image renewal, pagination, keyboard focus, and reader
restoration. OpenSpec `replace-feed-with-list-and-cards` is implemented locally and archived
with main specs synced (2026-10-14); no deployment in this session. Entry-list skeleton polish is complete.

Saved images and full article content are deployed and working in production; both
release gates are closed, completing OpenSpec `save-article-images` and
`fetch-full-article-on-open`.

UI refinement landed: dark-mode accent shades now resolve per color scheme with
contrast-guarded emphasis text and translucent selected tints, a `persimmon` (orange)
preset joins the catalog, the root font size scales to 112.5% on viewports of 1600px
and wider, and the sidebar uses the sans-serif face (user-approved). OpenSpec
`2026-11-04-refine-ui-typography-and-accent` is archived with `ui-typography` and
`accent-themes` specs synced.

Phases 0–5 are built and live at https://app.sparklerss.com (greader surface
live-verified; conformance suite runs in CI). Everything is done **except**:

1. **Phase 4 exit gate** — NetNewsWire *device* E2E (doc 02 checklist) is manual and
   still pending; until it passes, Phase 4 is "done, pending device verification".
2. **Phase 6** — the active backlog below (lifecycle cleanup and article splash
   persistence landed 2026-08-29; read later landed 2026-09-15). Saved images and
   full article content are deployed and functioning; their release gates are
   closed (OpenSpec `save-article-images` and `fetch-full-article-on-open`).
3. **Phase 0 leftover** — Lambda-side DSQL latency measurement (informational only;
   the app is live and fast enough that this never blocked anything).

> **Test-runner gap fixed 2026-09-15:** `pnpm test` never ran `apps/api/test/*.test.ts`
> because the Vitest include only matched `*.test.tsx` under `apps/`, so the greader
> conformance suite and the HTTP contract suite were silently skipped in CI. The include
> now covers both, and the API suites' table resets were completed so they no longer depend
> on file order. Treat "conformance suite runs in CI" as true from this date, not before.

## How state is tracked (session workflow)

Work happens in session-sized chunks (one Phase-6 item, or one clear slice, per
session). For each session:

- **Start**: read this Current-state block + the chunk's exit criteria below; that plus
  AGENTS.md is the complete handoff.
- **As you go, and before ending** — a failed session must not lose context: check off
  the roadmap item, append decisions/course-corrections to `docs/decisions.md`, and
  refresh the Current-state date, **in the same commit as the code** (docs-only
  commits are safe — the deploy pipeline ignores `*.md` pushes).

## Phase 0 — Foundations & risk spikes

**Goal:** prove the two riskiest assumptions before any real code: Aurora DSQL
connectivity from Lambda, and the auth split.

- [x] Repo scaffold: pnpm workspace, `apps/{api,web}`, `packages/{core,db,tooling}`,
      Biome, Vitest, TS strict, CI workflow running green on a trivial commit.
- [ ] **Spike A — DSQL**: create a short-lived scratch DSQL cluster (tagged
      `sparkle=spike`, deleted immediately after; logged in `docs/decisions.md`); connect
      from laptop (`@aws-sdk/dsql-signer` + `pg`) and from a scratch Lambda. Verify:
      `gen_random_uuid()` availability, Drizzle Kit push/migrate against DSQL, token
      recycling pattern, latency from Lambda.
  - [x] Laptop connectivity, `gen_random_uuid()`, Drizzle migration against DSQL,
        write-path smoke test, idempotent journal re-run — all green (findings A1–A12 in
        `docs/decisions.md`).
  - [ ] Lambda-side latency check (lands naturally with the Phase 1 api function).
- [x] **Spike B — auth split**: Cognito pool + hosted UI verified live via TF-managed
      stack (token mint, jose JWKS verification, hosted-UI reachability); stub
      `ClientLogin` covered by unit tests. Caught the missing-`aud` access-token gotcha
      pre-deploy (decisions.md).
- [x] Record spike outcomes (gotchas, deviations) in `docs/decisions.md`.

**Exit:** both spikes demoed end-to-end; gotchas folded back into docs 03/04. ✅
(Lambda-side DSQL latency check deferred to Phase 1 where a Lambda exists.)

## Phase 1 — Infrastructure skeleton

**Goal:** empty-but-real deployment through the full pipeline.

- [x] Terraform remote state (S3 + native locking via `use_lockfile`), OIDC deploy role
      (`sparkle-rss-github-deploy`), `envs/prod` composed from modules.
- [x] Modules: dns, web, auth, api, ingest, db — deployed; ingest runs stub handlers on a
      5-minute schedule with SQS+DLQ wired.
- [x] CloudFront serves the SPA at the real domain; `/api/*` reaches the Lambda;
      Cognito login works in production (admin-created user verified end-to-end).
- [x] GH Actions: main-branch apply pipeline (`ci.yaml`, OIDC, no static keys);
      lambda zip packaging. PR-level terraform plan deferred (solo-maintainer repo).

**Exit:** ✅ `https://app.sparklerss.com` loads the SPA, Cognito tokens authenticate
through the API Gateway JWT authorizer, and a protected `/api/v1/ping` returns
`{ok:true}` — deployed by CI from a clean checkout.
(First apply was bootstrapped from laptop before the OIDC role existed; logged in
decisions.md. Lambda↔DSQL latency measurement still open for Phase 2.)

## Phase 2 — Domain core

**Goal:** real data model and the first-party API the web UI will consume.

- [x] Drizzle schema + migrations (all tables from doc 03) applied to DSQL.
- [x] `packages/core` services: users, folders, subscriptions (+ URL discovery),
      entries (keyset pagination / unread / starred / mark-all-read), settings,
      api tokens, opml import/export.
- [x] `/api/v1`: me, folders CRUD, subscribe/unsubscribe, rename/move,
      entry listing with cursors, read/star toggles, mark-all-read, unread-counts,
      settings, OPML, API-token mint/revoke. Zod-validated, AppError-mapped.
- [x] Integration suites: service layer (`packages/core/test`) + HTTP contract
      (`apps/api/test/api.int.test.ts`) against Dockerized Postgres; migrations
      verified on DSQL (spike + pipeline migrate step).

**Exit:** ✅ contract suite green (62 tests) and live curl walkthrough of every
`/api/v1` route against production — including real-feed discovery
(hnrss.org → "Hacker News: Front Page"), folder move, OPML round-trip, token mint.
Remaining Phase-2+ follow-up: first-fetch backfill of entries lands with Phase 3 ingest.

## Phase 3 — Ingestion pipeline

**Goal:** feeds refresh themselves; OPML in/out works.

- [x] Orchestrator + SQS + worker: conditional GET (ETag/Last-Modified, manual
      redirects w/ permanent-hop persistence), `rss-parser`, `sanitize-html`
      allowlist, per-subscriber `ON CONFLICT` dedupe, exponential backoff capped
      at 24 h, partial-batch failure reporting.
- [x] OPML import/export over `/api/v1` incl. folder structure (shipped with
      Phase 2; web UI lands with Phase 5).
- [x] Alarms: DLQ depth, worker/orchestrator errors → SNS topic
      (`sparkle-rss-alerts`; subscribe an email to receive notifications).
      Structured JSON logs on every handler.

**Exit:** ✅ live verification 2026-08-24: orchestrator dispatch → worker fetched
hnrss.org → 20 sanitized unread entries served via `/api/v1/entries`;
failure path covered by integration test (404 feed → error_count/backoff recorded,
feed excluded from due set). OPML 100-feed scale test deferred to real usage —
mechanics identical to the verified single-feed path.

## Phase 4 — Google Reader API parity

**Goal:** NetNewsWire syncs. This is the compatibility milestone.

- [x] Every endpoint from doc 02 implemented behind `/api/greader.php`, sharing
      `packages/core` services with `/api/v1` (ClientLogin via DB-backed API tokens +
      stateless HMAC credentials; HMAC key in Secrets Manager).
- [x] **Conformance suite** (`apps/api/test/greader.conformance.test.ts`): 15 contract
      tests covering auth guard, discovery subscribe, dual id forms, timestamp units
      (sec/msec/usec strings), continuation pagination, xt filters, write-token quirks
      (empty/x tolerated, forged rejected), folder lifecycle through tags, OPML
      round-trip, mark-all-as-read ns bounds.
- [ ] NetNewsWire E2E checklist (doc 02) against a real device — **manual, pending**.
      Server URL `https://app.sparklerss.com/api/greader.php`; username `andrew`;
      password = an `srk_…` API token minted in settings.

**Exit:** conformance suite green in CI ✅ and live-verified 2026-08-24 (auth → list →
streams → edit-tag → unread-count against production data). Device E2E remains the final
gate before calling the milestone fully done.

## Phase 5 — Web reader MVP

**Goal:** the UI that makes this worth hosting.

- [x] Minimal-reader layout: collapsible sidebar (folders/feeds + unread badges),
      date-grouped infinite entry list, focused reading pane overlay,
      light/dark/system schemes, Space Mono chrome + sans reading surface
      (terminal-inspired theme from hn-tok).
- [x] Settings page: color scheme, density, mark-on-open, API token mint/revoke
      (shown once + copy), OPML import/export, sign out.
- [x] First-party Cognito auth through service endpoints with cookie-backed renewal;
      guarded shell;
      optimistic read/star mutations; cursor-based infinite scroll;
      unread badge correctness via single counts query invalidation.
- [x] Keyboard-first: j/k navigate, m read, s star, Esc close, Shift+A mark stream
      read, ? shortcut sheet.
- [ ] Lighthouse pass + virtualization for very long lists — **carried into Phase 6**
      (tracked there, not here).

**Exit:** ✅ deployed and live at app.sparklerss.com (bundle carries Cognito config
      is configuration-free; Cognito issuer/client settings stay on the API. Daily-driveable loop verified by author during Phase 6
usage window; design direction: terminal-inspired, colors adjustable.

## Phase 6 — Hardening & polish (ACTIVE)

This is the working backlog. Items are ordered by value/risk; each is a good
session-sized chunk. Check one off (and log it in `docs/decisions.md`) as it lands.

- [ ] **Code quality remediation** — see the [seven change briefs](remediation/README.md)
      for scope, sequencing, and acceptance criteria.

- [x] **Configurable home view** — account Settings controls the root redirect and sidebar
      ordering for All, Unread, and Today.

**Landed 2026-08-24** (see decisions.md):- [x] Feed favicon pipeline: icon extracted at ingest (RSS `<image>`, Atom
      `<logo>`/`<icon>`) into `feeds.icon_url` (GReader `iconUrl` populates
      automatically); web sidebar shows feed icons with a domain-favicon fallback.
- [x] Immediate first fetch: subscribing (web UI, OPML import, or GReader client)
      enqueues the new feed on the refresh queue — fetched within seconds instead of
      the next 5-minute orchestrator run.
- [x] Route-driven views: article view is `<stream>/e/:id` so back/forward work (deep
      links fetch via `GET /api/v1/entries/:id`); `/today` and `/unread` streams added;
      standing requirement that all view changes go through routes (doc 05).
- [x] Security hardening pass: prod CloudFront response-headers verified by curl on
      both SPA and `/api/*` behaviors (CSP, HSTS 1y + includeSubDomains,
      X-Frame-Options: DENY, nosniff, referrer-policy); API GW throttling confirmed
      live (rate 25/s, burst 50 — matches tf); token revocation in settings now
      requires a confirmation step.
- [x] **Lighthouse + virtualization** (carried from Phase 5): entry list virtualized
      (`@tanstack/react-virtual`, direct DOM updates + dynamic row measurement) —
      1,065-row stream scrolls with ~30 rows in the DOM and zero dropped frames;
      skeletons on first load; settings/modals code-split. Local Lighthouse pass on the
      prod build (Slow-4G + 4x CPU): 75/100, CLS 0, FCP-bound by model floor +
      ~150kB-gz critical JS. **User decision: score chase stopped** (personal-use app)
      — the chunk's "perf ≥ 90" exit is closed by decision, not by score; the
      1k-row-smooth-scroll exit is met. See decisions.md for the pass results and the
      tooltip-revert call.

**Landed 2026-08-25** (see decisions.md):
- [x] **Public marketing site** — new `apps/site` (Astro, static) served at the apex
      `sparklerss.com` (www 301-redirects to apex). Landing page + setup guide, styled to
      match the reader's design language (Space Mono + DM Sans, terminal-inspired
      dark/light). New `tf/modules/site` (S3 + CloudFront + apex/www DNS) and a second
      apex+www ACM cert in the dns module; deploy pipeline publishes `apps/site/dist` and
      invalidates CloudFront. *Exit: apex serves the site, www redirects, deploy pipeline
      publishes it.*

**Landed 2026-08-26** (see decisions.md):
- [x] **Mobile styling pass** — small-screen pass on the reader. The sidebar collapse
  shipped with no way to re-open it: a top-bar Burger now toggles it as a full-screen drawer
  below `sm` (auto-closing on navigation). Top bar de-crams on phones (Burger + brand +
  refresh/theme; stream title, all/unread filter, and mark-all-read move to desktop-only).
  Reading pane goes full-bleed with `100dvh` heights, iOS safe-area insets, a hidden
  byline row on small screens, and ≥40px touch targets; iOS auto-zoom on inputs is
  suppressed and `theme-color` follows light/dark.

**Landed 2026-08-26 (theme presets)** (see decisions.md):
- [x] **Accent themes** — five accent palettes (blue, scarlet, steel, magenta, purple)
  selectable on the settings appearance card as a color-swatch row with radios under
  each swatch. Implemented as a runtime palette swap under the single `accent` Mantine
  color key, so every existing `--mantine-color-accent-*` var, `light-dark()` rule, and
  `color="accent"` prop adapts in both light/dark without CSS changes. Persisted per-user
  via `user_settings` jsonb (`themeId` key), restored cross-device alongside
  `colorScheme`. Scaffolded as `ThemeDef` in `apps/web/src/themes.ts` so future style
  settings (e.g. fonts) extend the same shape. *Exit: choosing any theme updates the UI
  immediately and persists across devices.*

**Remaining (in suggested order):**
- [x] **Inbox rules** (2026-12-17) — opt-out Inbox, owned rule editor/preview,
      article-based creation, original feed predicates, retroactive evaluation,
      and scoped counts/bulk reads. All 579 tests and local browser acceptance
      pass; PR review and deployment pending. See docs 03/05 and OpenSpec
      `add-inbox-rules`.

- [x] **Channel end view** (2026-11-27) — a reader completion screen for Today,
      Unread, and All after confirmed pagination exhaustion. Returns through the
      existing reader session and preserves the channel view.
- [x] **Main-app icons** (2026-11-11) — reuse the public-site SVG for browser
      favicons, Apple touch icon, and 192/512px app icons with a separate maskable
      variant and web manifest. Lint and web build pass; implemented locally.

- [x] **Subscribe bookmarklet** (2026-11-07) — discover then confirm in a small
      authenticated popup with optional title/folder; web-only origin-root fallback,
      RSSFinder links in popup/manual errors, and sign-in return. Core/API/UI regression
      and fixture-backed browser acceptance cover priorities, timeouts, scoping,
      retries, cancellation, named-window reuse, keyboard, and light/dark layouts.
      OpenSpec `2026-11-07-add-subscribe-bookmarklet` archived with specs synced;
      implemented locally, no deployment.

- [x] **Reader session Back navigation** (2026-11-02) — opening a reader pushes once;
      j/k and next/previous replace within the session. Browser Back, reader Back,
      and Escape return to the opening surface; Forward reopens the last article.
      Swipe origin and Saved previews follow the same policy. Web tests, lint,
      typecheck, build, and fixture browser acceptance pass. OpenSpec
      `2026-11-02-consistent-reader-back` archived with spec sync; no production deployment.

- [x] **List/Cards/Swipe consolidation** — promote Feed to List and add a separate
      virtualized Cards grid (3 columns at md, 2 at sm, 1 below sm), fixed-ratio image
      placeholders, local preference migration, and reader scroll restoration. All
      141 web tests and browser fixture acceptance pass (2026-10-13); OpenSpec
      `replace-feed-with-list-and-cards` archived with spec sync (2026-10-14).
      No deployment in this session.
- [x] **Feed presentation** — third device-local mode with optional right-hand stored
      article thumbnails, aligned text, image fallback, responsive selector, and shared
      virtualized list/navigation. Browser fixture acceptance and 120 web tests pass
      (2026-10-13); OpenSpec `add-feed-view`. No deployment in this session.
- [x] **Entry-list skeleton polish** — explicit DOM bars with line slots and padding
      matching real single-line rows, plus a date-header placeholder. User visual
      review passed; temporary comparison controls removed (2026-10-13).
- [x] **Swipe story view** — optional device-local full-screen story presentation with
      native touch/mouse/trackpad scroll snapping, route-backed story position,
      hero-image rendering, favicon fallback, read-state styling, and unchanged
      standard-list behavior. Retired 2026-11-27.
- [x] **Remove Swipe** — remove the renderer, selector option, and index-based pagination.
      Migrate the local preference and preserve legacy story URLs and reader history.
- [x] **Feed and entry lifecycle cleanup** — unsubscribe deletes dependent
      user-scoped data in the correct order, feeds with no subscribers stop refreshing
      and enter grace-period cleanup, and future media associations have explicit
      ownership rules. This is the prerequisite for article-image persistence. ✅
- [x] **Save images from articles — implementation and local acceptance** (2026-10-10):
      reader hover/focus/touch controls, private durable copies with source snapshots,
      chronological mixed Saved list, preview/removal, independent source retention,
      and web-only API. Full suite: 292 tests; lint/types/builds and local Postgres/Floci
      walkthrough pass. See [08-article-images.md](08-article-images.md) and
      OpenSpec `save-article-images`.
- [x] **Saved images release gate** (closed 2026-11-04): CI Terraform plan and the
      additive DSQL migration ordering were reviewed before deployment; existing
      databases migrate before Lambda publication, and rollback keeps service cleanup
      safeguards, schema, and stored images. Deployed and confirmed functioning in
      production, completing OpenSpec `save-article-images`.
- [x] **Article splash images** — select the first credible feed image larger than
      256×256, copy accepted images into private reusable media storage, expose
      user-scoped metadata and five-minute presigned delivery URLs to the first-party
      API, and refresh active web queries before URL expiry. User-initiated image
      saving is tracked separately below. Design and phased implementation plan: [08-article-images.md](08-article-images.md). ✅
- [ ] **Compose-owned local runtime configuration** — move stable local API and ingest
      settings (including Floci endpoint, bucket, and credentials) into the Docker Compose
      runtime. Keep the root `.env` limited to true machine-specific overrides and secrets;
      `pnpm dev` and local ingestion must continue to receive the Compose configuration.
      *Exit: restarting the local stack provisions the runtime and image ingestion works
      without copying stable media settings into `.env`.*
- [x] **Read later** — a triage queue in the sidebar Streams block holding feed articles
      marked "read later" plus off-feed articles saved by URL (form + bookmarklet), with
      best-effort server-side article extraction. Deliberately invisible to the
      greader/NetNewsWire surface. Plan: [10-read-later.md](10-read-later.md). ✅
      *Landed 2026-09-15: storage/service, `/api/v1` routes + `isReadLater` on entry
      payloads, the queue UI and keyboard shortcut, inline URL saving with a
      SSRF-guarded fetch and Readability extraction, and the Settings bookmarklet.
      Remaining optional polish is listed in doc 10.*
- [ ] **First-party auth live verification** — the self-hosted Cognito flow is implemented
      in the repository; verify it against a designated Cognito test user before production
      rollout. See the `self-hosted-cognito-auth` OpenSpec change.
- [x] **First-party Cognito authentication** — replace hosted-login redirects with
      service-mediated sign-in, temporary-password setup, password recovery, and session
      renewal through a seven-day HttpOnly refresh cookie. Invite-only provisioning and the
      existing `/api/v1` JWT and Google Reader authentication contracts remain in place.
- [ ] **Shared outbound-fetch guard** — `feed/fetch-feed.ts` and `feed/discover.ts` still
      fetch arbitrary URLs with no address filtering and an unbounded `response.text()`.
      Adopt the guard and byte cap built for read later (`article/fetch-article.ts`) so feed
      fetching gets the same protections. *Exit: both feed paths reject private/metadata
      addresses and cap response size, with tests.*
- [x] **Full article content** (closed 2026-11-04) — manual and automatic-on-open
      fetching shipped: separate original/extracted bodies, durable claims and retry
      limits, the 500-character automatic threshold, web-only projection, and
      saved-image integration. Deployed and confirmed functioning in production,
      completing OpenSpec `fetch-full-article-on-open` (archived). Plan:
      [11-full-content-fetch.md](11-full-content-fetch.md).
- [ ] **PWA shell** — manifest + offline shell (installability without offline complexity);
      image lazy-loading pass in the reading pane. *Exit: app is installable; Lighthouse
      PWA criteria met; first-view images lazy-load.*
- [ ] **Cost & billing** — add the ~$20/mo AWS billing budget alarm (the doc 01 tripwire),
      then a cost review against the doc 04 table using real CloudWatch/DSQL numbers; set
      log retention policies. *Exit: alarm armed; actual monthly cost recorded in doc 04
      table and within estimate.*
- [ ] **NetNewsWire device E2E** (closes the Phase 4 gate) — run the full doc 02 checklist
      on a real NNW device against production. *Exit: every checklist box ticked.*
- [ ] **Docs refresh** — architecture diagrams vs reality, runbook additions from ops
      experience. *Exit: diagram in doc 01 matches `tf` + code; runbook table covers every
      task you've actually had to do by hand.*
- [ ] **Deferred-feature decision point** — search, labels, WebSub: re-prioritize using
      real usage; update doc 00 non-goals table accordingly. *Exit: each deferred feature
      is explicitly re-deferred or scheduled, with rationale in decisions.md.*

**Exit:** two weeks of daily use by the author across NetNewsWire + web with zero
manual interventions; cost within estimate.
