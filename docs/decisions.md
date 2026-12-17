# Decisions & Spike Log

Append-only log. Architecture decisions D1–D8 live in
[00-overview.md](./00-overview.md); this file records Phase-0 spike outcomes and any
course corrections discovered during implementation.

## Process correction (2026-08-22)

During Spike A, AWS resources were initially created by hand before a policy was agreed.
Clarified policy, now encoded as AGENTS.md invariant #2:

- Terraform owns everything that persists (`tf apply` = complete, `tf destroy` = no trace).
- Manual resources are allowed only for short-lived spikes, must be tagged `sparkle=spike`,
  and MUST be deleted immediately after; created/destroyed logged below.

## Resource ledger (Spike A)

| Identifier | How | Purpose | End state |
| --- | --- | --- | --- |
| `3ruavvj6ydxabjru5d24v46aza` | manual CLI | initial connectivity probe | deleted |
| `unuavwd4dlkvf5my3gprugycku` | manual CLI (tagged `sparkle=spike-a`) | cache/tombstone probes | deleted |
| 10× TF-managed dev clusters (dbuavxnqga…, dzuavxnqga…, ozuavydua7…, 5juavyx4zg…, fzuavyx4zg…, vvuavyx4zg…, druavzp66se…, fjuavzp66sw…, vruavzp66sl…, +1) | `terraform apply` in `tf/envs/dev` | iterative migration validation | all destroyed via `terraform destroy` |

Final verification: `aws dsql list-clusters` → `[]`. **Zero residue.**

## Spike A — Aurora DSQL: findings (2026-08-22)

Setup validated end-to-end: laptop → `@aws-sdk/dsql-signer` (admin token) → `pg` →
full Drizzle migration applied → smoke write path (insert user/feed/subscription/entry,
unread count, mark-read) → idempotent re-migration via journal. Repeated
create/migrate/destroy cycles through Terraform.

### Engine constraints discovered (all encoded in code now)

| # | Constraint | Mitigation (where) |
| --- | --- | --- |
| A1 | Identity columns require explicit `CACHE` ≥ 65536 or `= 1`; default PG identity fails | `.generatedAlwaysAsIdentity({ cache: 1 })` everywhere (`schema.ts`) — identical semantics to vanilla default |
| A2 | No `serial`/`bigserial` pseudo-types; drizzle's built-in journal table uses `serial` | `ensureMigrationJournal()` pre-creates `drizzle.__drizzle_migrations` with compatible identity (`packages/db/src/dsql-journal.ts`) |
| A3 | **No FOREIGN KEY constraints at all** (inline or ALTER) | Schema has no `.references()`; integrity + cascade deletes enforced by repositories in `packages/core` (Phase 2). Decision recorded in doc 03 |
| A4 | Standalone `ALTER TABLE … ADD CONSTRAINT` rejected | FKs (if ever reintroduced) must be inline; guardrail codemod `packages/db/scripts/inline-fks.mjs` wired into `pnpm db:generate` |
| A5 | Index creation requires async mode: plain `CREATE INDEX` rejected with "please use CREATE INDEX ASYNC" | Runtime rewrite in `migrateDsql()` only — vanilla PG can't parse ASYNC, so generated files stay portable (`dsql-migrator.ts`) |
| A6 | Partial indexes (`WHERE …`) unsupported | Composite indexes carrying state columns instead (e.g. `(user_id, is_read, feed_id, published_at)`); same queries, fine at personal scale |
| A7 | Sort order (`DESC`) in index keys unsupported | Plain ASC keys; btree backward scans serve `ORDER BY … DESC` on both engines |
| A8 | Multiple DDL statements in one transaction rejected | drizzle's stock runtime migrator unusable → custom statement-per-statement migrator with drizzle-compatible journal (`dsql-migrator.ts`); local/docker keeps stock transactional migrator |
| A9 | Multi-target `DROP TABLE a, b, c` silently unreliable | Always issue single-target DDL statements (our generated SQL is single-statement throughout) |
| A10 | DDL acknowledgments are unreliable during early cluster life — CREATE may return "already exists" while the object materializes asynchronously; even same-connection catalog reads can lag | Migrator tolerates already-exists for CREATE statements and logs loudly; fresh-cluster-per-cycle workflow (cheap via TF) sidesteps the window entirely |
| A11 | Dropped table names stay blocked for the cluster's lifetime (verified: 20 retries over 5 min never freed `api_tokens`) | Never drop-and-recreate names on one cluster; use a fresh cluster per cycle |
| A12 | Connecting as DB user `admin` requires action `dsql:DbConnectAdmin` + `getDbConnectAdminAuthToken()` (plain `DbConnect` tokens map to fine-grained users, not admin) | Pool factory + migrations use admin token; cluster policy grants both actions to allowed principals |

### Terraform provider notes

- `aws_dsql_cluster` exposes no `endpoint` attribute — derived from identifier:
  `<identifier>.dsql.<region>.on.aws`.
- `aws_dsql_cluster_policy` takes `policy` (not `policy_document`); no `skip_destroy`.

### Operational consequences

- **Migrations**: forward-only, single-statement, applied via `pnpm db:migrate`
  (auto-selects DSQL runner when `DSQL_ENDPOINT` is set). Dev cycle = new cluster, not
  drop/recreate.
- **Schema source of truth stays one file** (`packages/db/src/schema.ts`) valid on both
  engines; only index-DDL syntax is rewritten at runtime for DSQL.
- **Latency from Lambda**: still pending — validates naturally in Phase 1 when the api
  Lambda deploys against the real cluster.

## Spike B — Auth split: findings (2026-08-22)

TF-managed Cognito stack (`tf/modules/auth`: invite-only pool, PKCE SPA client, hosted-UI
domain with random suffix) applied via `tf/envs/dev`, then verified against live AWS:

- Test user created via `admin-create-user` + `admin-set-user-password`; token minted via
  `ADMIN_USER_PASSWORD_AUTH`.
- `jose` JWKS signature verification against the live issuer: OK (~200 ms first fetch).
- Hosted UI `/oauth2/authorize` → 302 to sign-in page; JWKS endpoint → 200.
- **Bug caught before deploy**: Cognito ACCESS tokens carry **no `aud` claim** — the
  client is identified by `client_id`. jose's `audience` option would have rejected every
  valid access token. Production middleware now verifies signature + issuer via jose,
  then asserts `client_id` and `token_use === 'access'` manually
  (`apps/api/src/app.ts`). Same fix applied to the spike verifier.

### Resource ledger (Spike B)

| Identifier | How | Purpose | End state |
| --- | --- | --- | --- |
| `us-east-1_uC6VdGZhM` pool + client `5jrasi1qe3f28gaqemf1lhl42r` + domain `sparkle-dev-8413a8c4` | terraform apply (`tf/modules/auth`) | hosted-UI/PKCE/JWKS verification | destroyed |
| cluster `m5uawkls6lidkh633b5apngx7e` | same apply | re-verify migrate+smoke after schema changes | destroyed |

Final verification: `aws dsql list-clusters` → `[]`; `list-user-pools` → none. **Zero
residue.**

### Operational consequences

- Phase 1's `auth` module is ready for prod composition (custom domain + cert later).
- The web API middleware's Cognito verification logic is proven against real tokens;
  remaining auth work is plumbing (hosted UI in the SPA, API Gateway JWT authorizer
  config — which performs its own verification server-side).

## Phase 1 — production bring-up (2026-08-23)

- `tf/envs/prod` composes all modules; state in S3 (`drewmey--devops-tf-state`,
  native locking via `use_lockfile`). First apply bootstrapped from laptop because the
  GitHub OIDC role is itself Terraform-managed (chicken-and-egg); every later apply runs
  through `deploy.yaml`.
- Live endpoints verified: SPA 200, SPA-fallback route 200, `/api/greader.php` → OK,
  protected `/api/v1/ping` → `{ok:true}` with a Cognito access token, `/api/v1/me`
  returns the real `sub`. JWT authorizer correctly rejects anonymous calls.
- Config errors hit during first apply (all fixed in modules): DSQL policy needs explicit
  `Version`; HTTP API v2 access logs reject `$context.http.method/path`; Lambda reserves
  the `AWS_REGION` env var; CloudFront managed policy names carry a `Managed-` prefix.
- Prod user creation stays manual/ops (`admin-create-user`) per invite-only decision D2.
- Fork configuration surface: `tf/envs/prod/terraform.tfvars` (domain, prefixes, repo) +
  backend bucket via `-backend-config` / repo variable `TF_STATE_BUCKET` + GitHub
  variables `AWS_DEPLOY_ROLE_ARN`, `AWS_REGION`.

## Phase 1 — pipeline debugging (2026-08-23)

Three issues found and fixed while standing up the deploy pipeline:

1. **GitHub OIDC `sub` format**: this account mints tokens with embedded IDs
   (`repo:rewdy@412050/sparkle-rss@1343344919:ref:refs/heads/main`), so standard
   sub patterns never matched. AWS also *requires* trust policies to scope on
   `sub`/`job_workflow_ref` (dropping it is rejected). Final policy: `aud` equals,
   `repository` equals, `ref` equals, plus dual-shape scoped `sub` StringLike.
2. **Terraform removed from GitHub hosted runners** → `hashicorp/setup-terraform@v3`
   (`terraform_wrapper: false`) added to both workflows.
3. **Backend block lost**: a main.tf rewrite dropped `terraform { backend "s3" {} }`,
   silently pinning both laptop and CI to local state. Diagnosed via
   EntityAlreadyExists storms on CI; fixed by restoring the block and force-migrating
   the 67-resource state to S3. Lesson: after any backend-affecting refactor, run
   `terraform init -no-color` and read the warnings.

Deploy role IAM was widened incrementally (route53 tags/change, OIDC provider CRUD) —
each gap surfaced as an AccessDenied during plan/refresh.

**End state**: `deploy.yaml` runs green end-to-end on push to main: quality gate →
build → OIDC assume → tf init/plan/apply (S3 state + native locking) → DSQL migrations →
asset sync + CloudFront invalidation.

## Phase 3 — ingestion live (2026-08-24)

- End-to-end verified in production: orchestrator → SQS → worker → DSQL fanout →
  `/api/v1/entries`. hnrss.org returned no ETag (Last-Modified only) — conditional
  GET handles both validators.
- Deploy-role IAM expansions are chicken-and-egg: the pipeline cannot grant itself
  new permissions, so role changes must be laptop-applied once before the next push
  (bit us twice with SNS/cloudwatch alarm perms). Now standard practice.
- Worker swallows per-record fetch errors after recording backoff (SQS redrive is
  reserved for genuinely broken messages via ReportBatchItemFailures).
- Feed claiming bumps `next_fetch_after` before enqueue; overlapping orchestrator
  runs therefore never double-dispatch.

## Phase 4 — greader parity live (2026-08-24)

- Full Google Reader surface implemented over the shared service layer; conformance
  suite (15 tests) runs in CI against Docker Postgres.
- Live production walkthrough verified: ClientLogin → subscription/list (folder
  categories intact) → unread-count (per-feed/folder/reading-list rollups, usec
  strings) → items/ids (+xt=read exclusion) → stream/contents envelopes (long-form
  ids, sanitized summaries) → edit-tag read toggle reflected in counts.
- Gotchas encoded by tests: Hono parseBody drops repeated form keys (greader clients
  repeat i=/a=/r=) → raw URLSearchParams parsing; JS object literals cannot express
  duplicate keys in tests; GR item envelopes require title alongside summary.
- Auth model: ClientLogin verifies Email=username + srk_ token, returns stateless
  `<userId>/<HMAC(key, userId:tokenHash)>` credential; requests re-derive from stored
  token hashes. HMAC key lives in Secrets Manager (`sparkle/prod/greader-hmac-key`),
  generated by Terraform.

## Phase 5.1 — reader improvements + immediate ingest (2026-08-24)

Session batch (commits `70b9d30`, `c3308ff`, `6b73d2f`, `985fcf4`). Decisions worth keeping:

- **The article view is a route** (`<stream>/e/:id`, e.g. `/all/e/123`), not modal
  state. Select/j/k push a history entry each; close/Esc replaces back to the bare
  stream path; deep links render from the list cache or fetch via
  `GET /api/v1/entries/:id` (404 across users). Standing requirement in doc 05:
  every view change goes through a route.
- **`/today` and `/unread` are virtual streams**: API stream `all` plus `pubFrom`
  (local midnight, client-computed) or `filter=unread`. Distinct client query keys;
  **no** greader surface change (doc 02 untouched).
- **Immediate first fetch**: `onSubscribed` hook on the subscriptions service →
  api Lambda sends the same `{ feedId }` message to the refresh queue (best-effort —
  a failed enqueue never fails the subscribe; no-op under `NODE_ENV=test`;
  in-process `processFeed` in local dev where there is no SQS). One hook covers web
  subscribe, OPML import, and GReader subscribe. Api Lambda gained `QUEUE_URL` +
  `sqs:SendMessage` (tf modules `api`/`ingest`).
- **Feed icons**: extracted at discover (subscribe time — new feed rows only) and at
  ingest (`recordSuccess` writes a non-empty `icon_url` only, so a feed that drops
  its icon keeps the stored one). Sources: RSS `<image><url>`, Atom `<logo>`/`<icon>`
  (rss-parser 3.13 `customFields.feed` — a single shared `feed` key, not per-format).
  Web sidebar falls back to a domain favicon service. GReader `iconUrl` populates
  automatically (already in the doc 02 contract — no change).
- **Theme persistence fix**: jotai base atoms now initialize from localStorage
  pre-mount; server settings apply through `getDefaultStore()`. The previous
  "mutate `atom.init` after mount" hydration was a silent no-op — that's why
  light/dark never stuck (density and mark-on-open were affected too).

## CI red herring: terraform fmt (2026-08-24)

`ci.yaml`'s `terraform fmt -check` had been failing on **every** push since 2026-08-24
15:57 — a pre-existing misaligned `locals` block in `tf/envs/prod/main.tf` that landed
with the local-dev-workflow commit. Because `deploy.yaml` doesn't run fmt and was green,
the red `ci` went unnoticed until the next deploy batch. Fixed in `985fcf4`.
Lesson: watch both workflows — a green deploy is not a green repo.

## Phase 6 — security hardening pass (2026-08-24)

- **Prod response-headers verified by curl** (both the S3/SPA default behavior and the
  `/api/*` behavior, which 401s without a token but still carries the headers):
  `content-security-policy` (default/script 'self', img/media https:, connect-src +
  frame-src scoped to the Cognito origins, `frame-ancestors 'none'`, base-uri +
  form-action 'self'), `strict-transport-security: max-age=31536000; includeSubDomains`,
  `x-frame-options: DENY`, `x-content-type-options: nosniff`,
  `referrer-policy: strict-origin-when-cross-origin`. All four cache behaviors attach
  the same policy in `tf/modules/web`; nothing to fix.
- **API GW throttling confirmed live** via `aws apigatewayv2 get-stage` (us-east-1,
  `$default` stage of `sparkle-rss-api`): rate 25/s, burst 50 — exactly the
  `default_route_settings` declared in `tf/modules/api`. Chosen values: a real
  NetNewsWire sync burst is well under 50 concurrent requests; 25/s sustained is
  generous for 1–3 users. If syncs ever start seeing 429s, API GW's
  `ThrottledRequests` metric in CloudWatch will show it (note: doc 04's
  "5xx/throttle alarms" for the api module does not exist in tf yet — flagged for
  the docs-refresh chunk to reconcile). No per-route overrides.
- **Token revocation now confirms first** (settings UI): the revoke button opens a
  small modal naming the token by label and warning that the client is disconnected
  immediately, instead of firing the mutation on click. Follows the existing
  subscribe/shortcuts `Modal` convention (component-local state, no new atom —
  server state still flows through react-query).

## Phase 6 — virtualization + Lighthouse pass (2026-08-24)

- **Entry list is virtualized** (`@tanstack/react-virtual` 3.14, `directDomUpdates`):
  day-group headers + entries flatten into one flat virtualized row list; row heights
  are measured dynamically (titles wrap to variable height); overscan 15. With
  `directDomUpdates`, positions of already-mounted rows are written to the DOM
  directly while scrolling; React only re-renders when the visible range changes.
  Verified against a 1,065-entry local stream (61.8kpx scroll height): 29–46 rows in
  the DOM throughout, **0 frames >33ms**, p99 frame 21ms, reached "end of stream".
- **j/k and deep links now scroll the active entry into view** (`scrollToIndex`,
  align auto). Previously nothing scrolled the list at all; with virtualization the
  target row must exist in the DOM, so this became a requirement, not a nicety.
- **Skeletons replace the "loading…" row** on first load (12 fixed-height rows
  matching the real row footprint) — also removes the list-replacement layout shift
  (Lighthouse CLS was 0 with it).
- **Bug found + fixed**: the infinite-scroll sentinel's `IntersectionObserver` used
  the viewport as root, but the list is a *nested* scroller — with virtualized (tall)
  content the sentinel only becomes reachable relative to the container. Now
  `root: scrollRef.current`. (It happened to work before because 50 non-virtualized
  rows fit close to the viewport; the virtualized 60kpx box exposed it.)
- **Auth guard fast-paths in dev**: with `VITE_AUTH_DISABLED=true` the guard starts
  `authed` instead of flashing "checking session…" first (removes a loader→shell
  layout shift in local runs; prod Cognito flow untouched).
- **Code-split the heavy, non-essential UI**: `/settings`, the subscribe dialog
  (extracted to `components/SubscribeModal.tsx`), and the `?` shortcut sheet are
  `React.lazy` chunks loaded on first open; `openEntry` is a stable `useCallback` so
  memoized rows don't re-render on every Shell render. `vite preview` now proxies
  `/api` like the dev server, so the production build can be exercised locally.
- **Lighthouse pass (local): 75/100, and the score chase was stopped by user
  decision.** Measured against the prod build via `vite preview` with dev auth
  (standard for an auth-walled SPA — prod is behind Cognito), default desktop
  throttling (Slow-4G + 4x CPU): CLS 0, TBT 20ms, FCP/LCP ≈ 2.2s. The real
  (unthrottled) FCP is ~190ms; the simulated gap is mostly model floor (562ms
  simulated TTFB + 150ms RTT) plus ~150kB-gz critical JS (react-dom, Mantine,
  TanStack Query, floating-ui via tooltips/modals). Code-splitting cut the critical
  JS 162→150kB gz. User call (2026-08-24): personal-use app — no further bundle/CSS
  diet. Concretely reverted/abandoned for it: Mantine `Tooltip` in the topbar had
  been swapped for native `title` attrs (−20kB gz) — **reverted** because the styled
  tooltips look and function better; the planned theme color-scale CSS trim
  (~2–3kB gz, real risk of subtle visual regressions) — not done.
- **Doc/code discrepancy found, not fixed (needs a decision)**: the roadmap's landed
  item "web sidebar shows feed icons with a domain-favicon fallback" has no backing
  code — `Subscription.iconUrl` exists end-to-end (API, types) but the sidebar
  renders no icons at all. Flagged for a future chunk or a decision that the item
  was never actually shipped.

## Public marketing site at the apex (2026-08-25)

Added `apps/site` (Astro, static) served at `sparklerss.com`; `www.sparklerss.com`
301-redirects to the apex. Decisions:

- **Astro over the existing Vite/React stack.** The site is static marketing content, not
  an app; Astro ships zero-JS pages and a content-friendly authoring model. It joins the
  workspace via `pnpm -r --if-present build/typecheck`, so CI/CD picks it up with no
  workflow changes beyond the publish step.
- **New `tf/modules/site`, not a reuse of `web`.** The web module is tightly coupled to the
  SPA (SPA rewrite, `/api/*` origins, SPA-specialized CSP). The site is S3-only with its
  own CloudFront distribution, security-headers policy (CSP allows Google Fonts), and a
  single CloudFront Function that both redirects `www`→apex and maps pretty URLs
  (`/setup/`) to the `index.html` files Astro emitted — S3 REST origins don't auto-serve
  index.html for directory paths.
- **Second ACM cert in the dns module** for apex + `www` SAN (us-east-1, DNS validation),
  gated by `create_site_cert`; the site module is `count`-gated by `create_site` so a fork
  can disable it cleanly.
- **Design language matches the reader** (Space Mono + DM Sans, terminal-inspired
  dark/light, same neutral/accent palette) so the marketing site and app feel like one
  product. Landing page is intentionally "spiced up" relative to the app's calm reader.
- **Setup guide is a single hand-authored `/setup` page** for v1; may move to a content
  collection if it grows.

- **Deploy-role S3 scope widened for the site bucket.** The OIDC deploy role's
  `WebAssetsBucket` statement was scoped to `sparkle-rss-web-*` only; the new site bucket
  (`sparkle-rss-site-*`) would have failed both `terraform apply` and the site publish step.
  Added the site bucket ARNs to the same statement.

## Terraform → single "THE infra config" root (2026-08-25)

Collapsed the two env dirs into one root module to make fork-and-deploy a one-file edit.

- **`tf/envs/*` removed.** `prod` moved up to become `tf/` (root), so `tf/` is now the
  composition root and `tf/variables.tf` is the single fork-facing config. The ephemeral
  `dev` env (db + auth, localhost callbacks, local state, no CI) existed only for bring-up
  spikes (see Spike A/B) and was already fully destroyed; it is not part of the fork story.
- **New domain inputs are full FQDNs.** `app_domain` (e.g. `app.example.com`) replaces the
  old `root_domain` + `app_hostname` split; the hosted zone is derived as the parent of
  `app_domain`. `site_domain` is its own input, used only when `deploy_site = true`.
- **New site toggle.** `deploy_site` (default `false` — most forks run app-only) gates the
  site module and its apex+www edge cert. Our install sets it true at `sparklerss.com`.
- **New auth toggle.** `allow_signups` (default `false`, invite-only) drives Cognito's
  `admin_create_user_config.allow_admin_create_user_only` in the `auth` module.
- **Suggestion surfaced as var.** `alarm_email` was already wired null in the ingest module;
  it's now a root variable so forks enable infra alerts without touching the module.
- CI (`TF_DIR=tf`), `.gitignore` (`tf/backend.conf`), and all docs updated in this commit.
  State key is unchanged (`sparkle-rss/prod/terraform.tfstate`) so the existing state is
  preserved — no re-import needed.

## PR terraform plan via read-only role (2026-08-25)

Deploy role correctly trusts only `refs/heads/main` (it writes); PRs could never show
a real plan. Added a second, strictly read-only `sparkle-rss-github-plan` role to the
`github-oidc` module, trusting `pull_request` refs, with a policy limited to state
read + managed-service reads. `ci.yaml` gains a `plan` job (PR-only) that assumes it,
runs `terraform plan`, and prints the diff to the job summary.

No circular bootstrap: the plan role is created by the next normal deploy (which uses
the already-working deploy role), then surfaced via the `plan_role_arn` output. Until
the repo variable `TF_PLAN_ROLE_ARN` is set (one-time, after the role exists), the plan
job logs a notice and skips rather than failing — expected for the very PR that
introduces the role.

## Cognito hosted UI: custom domain + managed-login branding (2026-08-26)

The login screen was the default Cognito look on an `amazoncognito.com` prefix domain.
Two changes, all in Terraform:

1. **Custom domain** `auth.sparklerss.com` — us-east-1 ACM cert + validation records in
   the `dns` module, `aws_cognito_user_pool_domain` switched from prefix to FQDN, and a
   Route53 A-alias to the Cognito-managed CloudFront distribution. This replaces the
   prefix domain (one-time replacement; the old prefix name is freed). CSP
   connect-src/frame-src now reference the custom domain automatically via the existing
   `hosted_ui_domain` output.
2. **Managed login branding** (`aws_cognito_managed_login_branding` on the SPA client) —
   settings JSON in `tf/main.tf` mirrors the web app theme (accent indigo, neutral
   palette, small radii) with light+dark variants. Managed login does not accept raw CSS;
   assets (logo, favicon) are uploaded via the console and do not conflict with IaC
   settings. Known provider quirk: any change to branding *assets* forces resource
   replacement; settings-only edits update in place.

Rejection considered: classic hosted-UI CSS customization — unreliable on prefix domains,
no dark mode, deprecated direction vs managed login; skipped.

## Mobile styling pass (2026-08-26)

The reader had a "mobile collapse" that was unusable: the sidebar hid below `sm` but
nothing could re-open it. First small-screen pass:

- **Top-bar Burger toggles the sidebar as a full-screen drawer** below `sm`, auto-closing
  on navigation (Mantine AppShell `collapsed: { mobile }`; Mantine forces the mobile
  navbar to full width, so there is no tap-away backdrop — close via the Burger toggle or
  by selecting a list item).
- **Top bar de-crams on phones** via `visibleFrom="sm"`: stream title, the all/unread
  filter group, and "mark all read" become desktop-only; the Burger shows on mobile only
  (stream switching incl. All-unread vs All-items already lives in the sidebar drawer).
- **Reading pane goes full-bleed**: `100dvh` heights, `env(safe-area-inset-bottom)`
  insets on the reader and stream scroller (`viewport-fit=cover`), `≥40px` touch
  targets in header/reader, byline row hidden below `md`, iOS input auto-zoom
  suppressed with a `16px` floor, and `theme-color` meta follows light/dark.

## Deploy fix: Cognito managed-login branding settings schema (2026-08-26)

Since the auth branding PR, every `terraform apply` failed with
`InvalidParameterException: UnknownProperty` for `$.colorScheme`,
`$.componentClasses.containers`, and `$.componentClasses.inputs`. Those keys
are not part of the AWS managed-login `Settings` schema: the valid top-level
keys are `categories`, `componentClasses`, and `components`, and
`componentClasses` only accepts `buttons`/`input`/etc. (no `containers`/`inputs`).
Colors are not set via a `colorScheme` map.

`tf/main.tf` now emits schema-valid settings: `categories.global.colorSchemeMode`
(`AUTO`), `componentClasses.buttons/input.borderRadius`, and
`components.form.borderRadius`. Custom accent/background colors are intentionally
deferred — hand-coding them risks another rejected apply; the robust route is a
`DescribeManagedLoginBrandingByClient` read-modify-write round-trip.

Follow-up (same day): the first fix used `colorSchemeMode = "AUTO"`, which AWS
rejects as `InvalidValue` — the API only accepts `LIGHT` or `DARK` (the `AUTO`
option exists in the web console only). Set to `"DARK"` to match the app's
dark-first default.

## Feature: accent theme presets (2026-08-26)

Added five accent palettes (blue default, scarlet, steel, magenta, purple) selectable on
the settings appearance card as a swatch row (radios under each swatch). Chosen approach:
**a single Mantine `accent` color key whose values are swapped at runtime** rather than
per-theme CSS or per-component conditionals. All existing `--mantine-color-accent-*`
usages (component `color="accent"` props, `light-dark()` CSS vars for hover/active) adapt
automatically, and light/dark compatibility is free because they already use `light-dark()`.

- Persisted per-user as the `themeId` key in the existing `user_settings` jsonb blob
  (generic merge service / `GET|PUT /api/v1/settings` — no schema or API change). Restored
  cross-device by `applySettings()` beside `colorScheme`.
- Scaffolded as `ThemeDef` in `apps/web/src/themes.ts` (`buildTheme` composes each preset
  from the def; `THEMES[themeId]` selected in `MantineProvider`), so future style settings
  (e.g. fonts, density presets) extend `ThemeDef` without changing consumers.
- Three CSS accent-shade usages (entry-row hover/active, shadow) kept shared with shade
  indexes 0/1/6/9 per theme; user approved refining per-theme values later if needed.

## Feature: system color scheme preference (2026-08-29)

The web appearance preference now supports `light`, `dark`, and `system`. The stored
preference remains separate from the resolved scheme: when `system` is selected, the
frontend follows `prefers-color-scheme` and passes the resolved light/dark value to
Mantine, including browser `theme-color` metadata. The top-bar control cycles through
all three preferences and uses the sun-moon icon for `system`.

## Fix: token expiry / silent-renew root cause (2026-08-29)

Users repeatedly stalled on `/login` and hit errors on `auth.sparklerss.com`. The app client
requested scopes `openid profile email` on an `authorization_code` (PKCE) grant and renewal
failed during the boot guard's warm-up and the API client's 401 retry; when renew failed,
`renewToken()` fired a fire-and-forget full `logout()`, and `/login` had no error path —
hence the stuck spinner.

- **Renewal needs no new scope.** Cognito returns a refresh token automatically for the
  `authorization_code` grant (its token endpoint issues one only for that grant type), so
  the client already had a refresh token. `offline_access` is **not** a supported Cognito
  scope (a Terraform apply adding it was rejected with `ScopeDoesNotExistException`) and is
  not required. Refresh grants renew via a CORS `POST` to the token endpoint (no hidden
  iframe, no third-party cookies); the token endpoint returns
  `Access-Control-Allow-Origin: *`, and the Terraform provider exposes no origin field.
- **On-demand renewal**: `automaticSilentRenew` disabled; `accessToken()` and the API
  client's 401-retry are the single code path that owns token freshness (was three racing
  triggers across tabs).
- **Classify renewal failure**: a provider rejection (`ErrorResponse` with `error`, e.g.
  `invalid_grant`) clears local credentials and redirects to `/login`
  (`SessionExpiredError`); a network/timeout failure rethrows *without* clearing the
  session — transient blips no longer destroy it.
- **Boot guard re-checks expiry** after the warm-up renewal instead of mounting authed on
  a dead token, and **`/login` now surfaces redirect errors with a retry action**.

Deploy note: only the frontend changed behavior (the Cognito client keeps its existing
scopes), so the fix takes effect on the next web bundle release — no Terraform apply is
required and existing sessions are unaffected.

## Phase 6 — feed lifecycle cleanup (2026-08-29)

- Unsubscribing still deletes a user's materialized entries immediately, but now marks
  the shared feed `orphaned_at` when no subscriptions remain. Due-feed selection requires
  an active subscription, so orphaned feeds stop refreshing instead of being fetched and
  fanned out to nobody.
- Resubscribing clears `orphaned_at`, allowing a quick resubscribe to reuse shared feed
  metadata and validators.
- The orchestrator removes orphaned feed rows after a 72-hour grace period, rechecking
  for a concurrent resubscribe before deletion. This is application-enforced because
  DSQL has no foreign keys.
- Article media is not part of this migration. Its lifecycle contract is documented in
  `docs/08-article-images.md`: automatic splash associations are removed with entries,
  explicit saved images survive unsubscribe, and unreferenced binary objects are
  garbage-collected after a grace period.

## Phase 6 — article splash persistence (2026-08-29)

- The worker selects the first non-icon/avatar image candidate whose intrinsic width and
  height are both greater than 256 pixels, using bounded HTTP fetches and supported
  JPEG/PNG/WebP/GIF validation. Image failures remain best effort and do not fail feed
  ingestion.
- Accepted bytes are immutable objects in a private Terraform-managed S3 bucket,
  content-addressed by SHA-256. DSQL stores object metadata in `media_objects` and
  user-scoped entry associations in `user_media`; `/api/v1/media/:id` authorizes the
  association and redirects to a short-lived presigned S3 URL.
- User-initiated saved-image behavior and its UI remain deferred, but the `kind` field
  and media service are intentionally shaped to support it later.

## Phase 6 — article-image ingestion follow-up (2026-09-01)

- Image discovery runs against the raw feed HTML, while sanitized HTML remains the stored
  article content. This preserves lazy-loading attributes and `srcset` data without
  weakening the content-safety boundary.
- Candidate discovery accepts `img`/`source` markup, common lazy-loading attributes,
  `srcset`, image enclosures, and HTTP redirects. AVIF is accepted alongside JPEG, PNG,
  WebP, and GIF; the existing public-image, byte, dimension, timeout, and candidate-count
  limits remain in force.
- Worker logs now report whether media persistence is configured and how many image
  candidates were seen and selected. Image download or validation failures remain
  best-effort and do not fail feed ingestion.

## Phase 6 — swipe story presentation (2026-08-29)

- Added an optional full-screen story presentation selected by a device-local header
  toggle. The existing standard list remains the default and unchanged; the preference is
  not stored in account settings or encoded in routes.
- Swipe up/down and keyboard navigation move through the current stream order. `Read`
  reuses the existing route and mark-on-open behavior; merely swiping does not mark an
  entry read.
- Stories use stored article hero images when present. Without one, the view uses a theme
  background and may show the small feed favicon beside the source title; a favicon is
  never promoted to hero imagery.
- The active story position is route-backed: the first story uses the ordinary stream URL,
  later stories use `<stream>/story/<zero-based-index>`, and query view parameters remain
  in the URL. This preserves refresh and browser history position. Opening an article and
  using its back button follows the browser history stack to the story that opened it.
- The story surface uses native vertical scrolling with mandatory CSS scroll snapping and
  `IntersectionObserver` route synchronization. A custom pointer-drag or wheel handler
  was rejected because it interrupted smooth snap settling, especially for desktop mouse
  wheel input.
- Read stories remain actionable but use a gray Read button with a Lucide check icon and
  a slightly muted headline, while unread stories retain the normal emphasis.

## Phase 6 — local runtime configuration follow-up (2026-09-01)

- Stable local media settings should not be copied into the developer's `.env`; that file
  is reserved for true overrides, machine-specific values, and secrets.
- The current API and local ingest commands run as host processes, so Docker Compose
  environment variables cannot reach them. The next local-development change will move
  those runtimes into Compose (or an equivalent Compose-owned wrapper) so the Floci
  endpoint, bucket, and credentials have one local source of truth.
## 2026-09-02 — Deliver private article images through entry payloads

The web API now adds a five-minute presigned S3 URL and its absolute expiry timestamp
to each authorized `articleImage` in entry list and single-entry responses. The browser
renders that URL directly because an `<img>` request cannot carry the SPA's Cognito
`Authorization` header; the existing protected `/api/v1/media/:id` redirect remains as
a compatibility/fallback path. Entry queries garbage-collect inactive pages after four
minutes and refresh active pages 30 seconds before their earliest image URL expires.
The bucket remains private with worker write and API read IAM permissions only.

## 2026-09-15 — Read later, slice 1: storage and service

Plan and sign-off record: [10-read-later.md](10-read-later.md).

- Read later is a new `/api/v1`-only feature: a triage queue holding feed articles marked
  "read later" plus off-feed articles saved by URL. It is deliberately invisible to the
  Google Reader surface (greader has no such concept), so the compatibility contract and
  NetNewsWire behaviour are unchanged and the conformance suite remains the regression
  gate for that boundary.
- The starred stream keeps its existing "Saved" label for now. Renaming it is a separate
  workstream and is explicitly not part of this feature.
- Off-feed articles live in their own `read_later_items` table instead of being
  materialized as `user_entries`: that table is feed-shaped (NOT NULL `feed_id`, part of
  its dedupe key) and feeds "All items", unread counts, and the greader codecs, so a
  synthetic per-user feed would have leaked saved URLs into all of them.
- `entry_id` is nullable and set when an item came from a feed article. Entry content and
  read state are resolved from `user_entries` at read time rather than copied, so a
  re-published entry stays correct. `read_later_items.is_read` is authoritative only for
  URL-sourced items. Unsubscribing deletes the entry but leaves the saved item listable;
  such items report `status='error'` and are treated as read so the unread badge cannot
  stick forever.
- DSQL has no partial indexes, so idempotency reuses the `user_entries.guid_hash` trick: a
  plain unique key over `(user_id, dedupe_hash)` where the hash covers `entry:<id>` or
  `url:<normalized url>`. URL normalization lowercases the host, drops the fragment,
  strips `utm_*`/click-id params, and sorts the rest, so re-saving the same article
  updates the existing item and moves it back to the top of the queue.
- `saved_at` is written by the application at millisecond precision so the keyset cursor
  can round-trip it exactly; the DB `now()` default would carry microseconds the cursor
  cannot represent. The shared stream cursor gained a `saved` sort key, and its id field
  now accepts uuid row ids as well as decimal entry ids.
- Landing this slice: schema plus migration `0003`, the `packages/core` read-later service
  (list, save/remove entries, save URL, read state, count), cursor and normalization unit
  tests, and Docker-Postgres integration coverage including cross-user isolation. No API
  routes or UI yet — next slice is the `/api/v1` surface plus an `isReadLater` flag on
  entry payloads.

## 2026-09-15 — Read later, slices 2–5: API, queue UI, URL saving, bookmarklet

- `/api/v1` gained `GET /read-later`, `POST /read-later` (save a URL), `PATCH
  /read-later/entries` (add/remove feed entries), `PATCH /read-later/read`,
  `DELETE /read-later`, and `GET /read-later/count`. Entry and single-entry payloads now
  carry `isReadLater`, filled by the first-party API only: the flag is decorated in
  `apps/api` rather than in the shared entry service, because `/api/greader.php` shares
  that service and never reports it. The conformance suite stays green untouched, which is
  the evidence that read later did not leak into the compatibility contract.
- Read-later items are `Entry`-shaped and paged with the same cursor, so `EntryList`,
  `StreamInner`, and the reading pane render the queue without a second list
  implementation; the API client routes the `readLater` descriptor to `/api/v1/read-later`
  instead of the entry stream endpoint. Their ids are uuids, so `mark read` and `remove`
  address them directly while `star` and entry read-state still target the numeric entry id.
- URL saving runs inline in the request, as agreed: `POST /read-later` fetches the page,
  extracts a readable copy with `@mozilla/readability` on a `linkedom` DOM, and runs the
  result through the same `sanitizeEntryHtml` allowlist as ingested feed content.
  `linkedom` over `jsdom` for its lack of native dependencies. A body with less than ~250
  characters of prose is rejected so a nav bar or cookie notice cannot masquerade as an
  article; the item then degrades to title-plus-link (`status='ready'`, no body) rather than
  pretending to have content.
- The new outbound fetch is the only genuinely new attack surface, so it is guarded:
  http(s) only, hostname resolution checked against loopback, private, link-local, CGNAT,
  multicast, and cloud-metadata ranges, re-validated on **every** redirect hop, bounded at
  2 MB read and a 10 s timeout, and never forwarding credentials. A blocked or malformed
  address fails with 400 (the user's mistake); any other fetch failure still saves the link
  with `status='error'` so an article is never silently lost. `feed/fetch-feed.ts` and
  `feed/discover.ts` still lack these protections — adopting the shared guard is a roadmap
  item, not a silent omission.
- The bookmarklet is shipped as a Settings card (`lib/bookmarklet.ts`), not a server
  feature: it gathers the page URL, title, and selected text, then opens
  `/read-later/new?url=&title=&excerpt=&auto=1` in a small window. A bookmarklet runs in the
  article's origin and cannot read our session, so the app must own the request.
- UI decisions: the read-later stream is excluded from the unread filter and
  mark-all-read controls (it is a queue, not a subscription stream); `l` toggles the queue
  and removes the item when the pane was opened from it; saved URLs hide the star action;
  the saved item's date falls back to `saved_at` when the source page has no publish time.

## 2026-09-15 — Two pre-existing defects found while building read later

Both were found by, and are now covered by, tests written for read later.

- **Cross-user leak in keyset pagination (fixed).** The cursor tie-break branch is raw SQL,
  and drizzle does not parenthesize raw SQL chunks inside `and(...)`. Both `entries.list`
  and `read-later.list` were assembling `user_id = $1 and a < x or (a = x and id < y)`,
  which SQL parses as `(user_id AND a < x) OR (a = x AND id < y)` — so a page could include
  another user's row whenever its sort timestamp equalled the cursor's. The branch is now
  explicitly parenthesized in both services, with regression tests that page with a cursor
  aimed at a foreign row.
- **The API test suites were not running (fixed).** `vitest.config.ts` included
  `apps/*/test/**/*.test.tsx` but not `*.test.ts`, so `apps/api/test/api.int.test.ts` and
  `apps/api/test/greader.conformance.test.ts` — the HTTP contract and the greader
  conformance suite — were silently skipped by `pnpm test` in CI. The include now matches
  both extensions, and the API suites' pre-test `DROP TABLE` lists were completed (media and
  read-later tables were missing) so they pass regardless of which suite ran first. The
  conformance suite is now genuinely part of CI.

## 2026-09-15 — Read later UI pass: sidebar sections and the bookmarklet

- The sidebar grew a third section. **Streams**, **Folders**, and **Feeds** each get an
  uppercase heading, and there is exactly one divider per section boundary: one closing
  Streams, and one closing Folders. The Folders section (heading, rows, and its divider) is
  omitted entirely when the user has no folders, which is what previously produced two
  rules back to back. Feeds carries no trailing divider because it already ends the list.
- The `+ add` menu moved from the **Feeds** heading to the **Streams** heading, since
  adding is a global action rather than a feeds property, and gained an "add article…"
  entry. The `+ add article` button that briefly lived in the top bar was removed with it.
  The feed-list options menu (the "unread only" toggle) stayed on the **Feeds** heading,
  where it belongs.
- A collapsed section under the add-article form offers the bookmarklet, using a shared
  `BookmarkletLink` component so the settings card and the form cannot drift apart.
- **React 19 blocks `javascript:` hrefs.** It replaces the attribute with a throw-stub, so
  a bookmarklet rendered as a normal `href` prop is a dead drag target (the copy-code
  button still worked, which is how this could have shipped unnoticed). The URL is now
  written onto the anchor node in an effect; dragging reads the DOM attribute, so the drag
  affordance survives. There is a test asserting the rendered href, because the failure is
  invisible in the component source.

## 2026-09-23 — Future-dated feed entries are clamped at parse time

- A feed entry whose `<updated>`/`pubDate` is in the future was stored verbatim, so it sorted
  to the top of every date-ordered stream and, because the web UI buckets anything at or
  after local midnight as "today" (`apps/web/src/lib/date-grouping.ts`), it appeared pinned
  under **Today** while showing its own future date. This was observed live: the Allen Pike
  feed declared `2026-09-30`, a week ahead of the crawl.
- Decision: a future publish time is almost always a source bug, and our ingest runs on a
  short cadence, so `parseFeed` now clamps any future `publishedAt` to the parse time
  (`packages/core/src/feed/parse.ts`). The missing-date and unparseable-date fallbacks already
  used "now", so this is the same fallback applied to a third case. No UI change is needed
  once the data is clean.
- Note: entries are insert-only (`onConflictDoNothing`), so this does **not** repair rows
  already stored with a future date, and a later correction in the source feed will not
  propagate either. Existing bad rows need a one-off data fix; a self-healing upsert remains
  an open option if source corrections turn out to be common.

## 2026-09-23 — The bookmarklet shows the form and confirms in place

- The bookmarklet opened `/read-later/new?…&auto=1`, which submitted the prefilled form
  immediately and then navigated the popup to the saved item. That read as "it saved and
  threw me at the article": the user never got to review or edit the prefill, and the popup
  ended up showing the reading pane instead of a result.
- Decision: the bookmarklet no longer auto-submits. It passes `popup=1`, and the form waits
  for an explicit save. In that popup variant, a successful save replaces the form in place
  with a short "saved" confirmation and a close button, rather than navigating; saving from
  inside the app still opens the saved item as before. Popup detection also falls back to
  `window.opener` so windows opened before this change still confirm in place.
- The `auto` parameter is gone, so a stale bookmarklet from an earlier copy still prefills
  correctly and simply waits for the user instead of failing.
- Follow-up tweaks the same day: the bookmarklet popup settles at 530x460 (it was briefly
  widened to 650x530, but the form fits better when it stays narrow), and the collapsed
  "save articles with one click" section was removed from the save-article form. Bookmarklet
  setup now lives only in the settings card, so the form is only ever the form;
  `BookmarkletLink`'s rendered `javascript:` href — the React 19 workaround that previously
  had no test of its own — gained one in `apps/web/test/bookmarklet-link.test.tsx`.

## 2026-09-23 — One save form, two variants

- The form was split from `SaveArticlePage` into `components/SaveArticleForm.tsx` with a
  `variant` prop, because the bookmarklet's window and the in-app page need the same fields
  and the same save call but different dressing.
- `variant="page"` is the in-app form (explanatory copy, field hints, and it opens the saved
  item after saving). `variant="popup"` drops the intro paragraph and the `optional; …`
  descriptions, and confirms in place with a close button.
- The variant is chosen in `Shell` from `?popup=1` / `window.opener`, not by the form, and
  the popup branch returns before the `AppShell` wrapper — that is what removes the topbar
  and sidebar. We kept one route (`/read-later/new`) rather than adding
  `/read-later/bookmarklet`: the popup is the same operation with different chrome, and an
  existing bookmarklet keeps working unchanged. If the two ever need genuinely different
  routes (e.g. the popup grows its own data loading), a dedicated path is the next step.
- `SaveArticlePage.tsx` is gone; `Shell` lazy-imports the form component for both variants,
  so the code-splitting intent (keep the form off first paint) is preserved.
## 2026-10-05 — First-party Cognito authentication

- Replaced the SPA's hosted-login PKCE redirect with same-origin `/api/auth/*` endpoints
  backed by Cognito password authentication. Sign-in handles admin-created users who must
  set a permanent password, and forgot/reset flows return generic account lookup responses.
- The API returns the one-hour access token to the SPA and keeps the seven-day refresh
  token in a Secure, HttpOnly, SameSite=Strict cookie scoped to `/api/auth`. The SPA keeps
  access tokens in memory and renews through the API after reload or a protected API 401.
- The Cognito app client remains public and invite-only provisioning stays unchanged.
  API Gateway keeps only `/api/v1/*` behind the Cognito JWT authorizer; `/api/auth/*` is
  explicitly open for the auth exchanges and the greader API retains its existing token
  authentication.
- The old browser OIDC package, callback route, and web build-time issuer/client settings
  were removed. Cognito hosted-login infrastructure remains managed in Terraform during
  rollout; no database change is required.
- The deployment pipeline applies the API Gateway and Cognito app-client changes before
  publishing the new SPA, so the new open auth routes are live before the UI calls them.
  Existing hosted-login resources remain available during rollout. Rollback restores the
  prior SPA build and the previous 30-day refresh-token setting; the hosted-login callback
  configuration is retained in Terraform for that path.
- Local checks passed for the auth API, the web auth flows, and existing API/Google Reader
  contracts. With the user's approval, a disposable verification user was created in the
  production pool with invitation delivery suppressed. Cognito's temporary-password
  challenge, permanent-password change, refresh, and refresh-token revocation succeeded.
  Password reset succeeded through the new API endpoint, and live API refresh/sign-out
  routes succeeded against Cognito, including rejection after token revocation. After the
  pipeline deployed Terraform, the production app client reported `ALLOW_USER_PASSWORD_AUTH`
  and a seven-day refresh lifetime; the user confirmed a successful login. The one-time
  reset code was removed from the local secret file. After the post-deploy walkthrough,
  the disposable Cognito user was deleted and its username/password were removed from the
  local secret file.

## 2026-10-10 — Explicit saved article images (local implementation)

- Implemented OpenSpec `save-article-images`: reader image controls support hover,
  focus, keyboard and touch; confirmed saves appear with starred articles ordered by
  save time. Dedicated preview routes fetch independently, preserve source attribution,
  and support association removal without changing article state or deleting shared bytes.
- Saved associations snapshot article/feed or URL provenance in `user_media`, use
  source identity plus normalized image URL for concurrent dedupe, and retain the original
  save time. Feed-backed read-later views resolve to the same entry identity. Unsubscribe,
  orphan-feed cleanup, and URL-article deletion leave explicit saves intact.
- Explicit fetching pins validated public DNS addresses to the connection, rechecks every
  redirect, carries no user credentials, and bounds download time, bytes, dimensions,
  and formats. AVIF box boundaries are checked before header parsing, including zero-size
  properties. JPEG/PNG/GIF/WebP/AVIF fixtures and malformed-container tests pass. Small
  intentionally selected images are accepted independently of automatic splash thresholds.
- Additive migration `0004_complete_kree` uses nullable fields and plain ascending/unique
  indexes; DSQL's migration runner rewrites index creation to ASYNC. API writes are limited
  to the existing private media prefix. Shared objects use conditional immutable puts;
  physical orphan-byte collection remains a separate change.
- The existing deployment workflow published Lambdas before migrations. It now migrates
  an existing database before Terraform updates Lambda code, with the post-apply idempotent
  migration retained for initial provisioning/replacement. Rollback restores the prior web
  UI while keeping the service cleanup protections, additive schema, and stored copies;
  reverting the older indiscriminate cleanup could discard saved associations.
- Local verification: all 35 test files / 292 tests pass against Docker Postgres, including
  unchanged Google Reader conformance. Biome, TypeScript for all app packages, Astro check,
  web and all three Lambda builds, Terraform validation/fmt, and strict OpenSpec validation
  pass. Generated Floci runtime state is excluded from Biome.
- Browser walkthrough against disposable test data and Floci on port 4577 confirmed feed
  and URL article saves, desktop hover and keyboard activation, mobile touch visibility,
  stored-copy delivery after unsubscribe/source deletion, preview reload, association removal
  with a sibling shared copy retained, global cursor paging, back/forward, article-only `j`
  navigation, and exact list scroll restoration (3476px before/after).
- CI Terraform plan / live DSQL migration review remains task 6.3; it is not marked complete.
  No production deployment, manual AWS resources, or Terraform apply occurred. Local API/web
  review servers use the disposable `sparkle_test` database, never the user's dev database.

## 2026-10-13 — Entry-list skeleton spacing (visual review pending)

- Replace generated pseudo-element bars with explicit metadata/title elements in each
  of the 12 placeholder rows. Use a literal 4px gap rather than the undefined
  `--mantine-spacing-xxs` token, and a 68px minimum height matching the list's estimate.
  Preserve the existing widths, colors, rounding, and pulse animation; hide decorative
  bars from assistive technology and announce loading once through a status element.
- At the user's request, `FORCE_SKELETON_PREVIEW = true` temporarily forces the entry
  list to show placeholders for manual review with `pnpm dev`. Visual acceptance and
  removal of this override remain pending; this chunk is not ready for release.
- Follow-up: replace the constant override with a temporary absolutely positioned
  Show articles / Show skeleton button. Its device-local Jotai state starts with the
  skeleton visible, while actual pending requests still show loading normally.
- Visual-review follow-up: add a leading date-label and count placeholder using the
  same Group spacing and xs text line height as the real first date header.
- Visual-review follow-up: remove the 68px minimum row height and fixed gap. Center
  bars in slots sized from the actual metadata/title typography, and match the real
  row padding and metadata margin so single-line rows have the same vertical footprint.
- User accepted the layout on 2026-10-13. Remove the temporary comparison button and
  preview atom before committing; the normal query-driven loading behavior is restored.


## 2026-10-13 — Feed presentation

- Add Feed alongside List and Swipe using the existing device-local
  sparkle.ui.storyPresentation key. Existing values stay valid and unknown values
  fall back to List. Saved remains the mixed library and preserves the preference.
- Keep article text at the same left inset for every row. Optional thumbnails sit
  on the right (96×72 desktop, 72×72 mobile), crop with object-fit cover, and disappear
  without an empty slot after failure. No image extraction, generated derivatives,
  API/schema/infra, or Google Reader changes are introduced.
- Share EntryList date grouping, pagination, dynamic virtualization, reader callbacks,
  and the signed-URL expiry refresh. Feed rows are native keyboard buttons; thumbnail
  images are decorative. On narrow headers the brand contracts to its sparkles mark.
- Browser mode-switch review exposed stale estimated positions for unchanged-height
  rows after clearing measurements. Re-measure all mounted rows before paint on mode
  changes, and round Feed measurements upward to avoid fractional-pixel overlaps.
  A regression test covers remeasurement even when no resize event fires.
- Local acceptance used intercepted disposable fixtures, not production data:
  light/dark screenshots at 320/390/768/1440 CSS pixels, landscape/portrait/square/wide
  images, long names/headlines, read/unread text, notes, and failed imagery. Measured
  headline/metadata left coordinates were identical across mixed rows; no horizontal
  overflow. Browser review retained the initial thumbnail sizes.
- Verify Today/All/Unread/folder/subscription/Read later and story deep links,
  filters/sort, reader j/k, Back/Escape, mark-on-open enabled/disabled, and Saved
  exclusion. Mode changes do not write read state. Advancing browser time through
  the five-minute signing window triggered query refresh and replaced a failed URL.
- A 1,100-entry fixture paginated through entry 1100 with at most 41 mounted article
  rows in the initial walkthrough. Original-image bandwidth remains a known trade-off;
  thumbnails use lazy loading and bounded virtual mounting.
- Validation: all 16 web test files / 120 tests, pnpm lint, pnpm typecheck, and
  pnpm build:web pass. No production deployment or manual AWS changes occurred.


## 2026-10-13 — Consolidate List and add distinct Cards presentation

- Replace text-only List with the former Feed thumbnail layout and remove the separate
  Feed selector choice. The final device-local modes are List, Cards, and Swipe; Cards
  is a separate grid, and Swipe retains its full-screen scroll-snap interaction.
- Normalize legacy `sparkle.ui.storyPresentation = feed` to `list` before first paint,
  preserving other local settings and never storing the selection in account settings.
- Cards uses the existing theme viewport breakpoints: 3 columns at md and above, 2 at
  sm through below md, and 1 below sm. Date headers span the grid; row order stays the
  stream order. A reserved 16:9 media slot uses authorized stored images or a themed
  decorative newspaper placeholder for missing/failed imagery. Favicons remain small
  metadata marks. No image derivatives, fallback fetches, or API changes are introduced.
- Virtualize measured grid rows with five-row overscan and retain focused rows; logical
  Tab/Shift+Tab traversal mounts offscreen targets. Remeasure only on layout changes,
  not on page appends or signed-URL refresh, to avoid discarding valid heights.
- List/Cards stream surfaces remain mounted, hidden, and inert during reading. Keep
  their layout dimensions rather than using display:none: zero-size measurements caused
  an observed card-restoration regression. Suspend their pagination observer while
  hidden. Swipe keeps its existing route-backed remount behavior.
- Local verification: all 141 web tests pass, including mode migration, card grouping,
  image failure/renewal, pagination, reader mark-on-open on/off, read-later mutation,
  j/k, Back/Escape, and Saved isolation. Workspace typecheck, lint, and web build pass.
  Fixture-backed Chromium checks cover 320/767/768/991/992/1440px, light/dark, long
  headlines/notes, sidebar and reader states, 60 forward/20 backward focus steps,
  180-story pagination with bounded mounted cards, renewed signed-image delivery,
  local reload/migration, and no read writes from scrolling or mode switching.
  Checks use intercepted local fixtures rather than production data. No deployment.


## 2026-10-14 — Archive List/Cards/Swipe consolidation

- All 13 implementation tasks are complete. Synced the four Cards requirements into
  the new main capability and updated all five existing Feed-presentation requirements
  to describe List, retaining every existing scenario name and the capability path.
- Verified both main specs match every delta requirement/scenario and pass strict
  validation. Archived the change at
  `openspec/changes/archive/2026-10-14-replace-feed-with-list-and-cards`.
- The implementation, tests, docs, synced specs, and archive are committed together.
  Prior checks remain applicable: 141 web tests, workspace typecheck, lint, web build,
  and local browser fixture acceptance passed. No production deployment in this session.

## 2026-10-27 — Full content uses one service, triggered by reader opens

- Confirmed manual first, then automatic when a reading pane opens; ingestion and
  story scrolling do not fetch. Both milestones share a durable operation.
- Preserve feed HTML for Google Reader. Only web responses select separately
  retained extraction; no existing-data scraping backfill. Automatic eligibility
  was subsequently narrowed to a readable-text threshold as recorded below.
- Coordinate attempts with per-entry tokens and bounded per-user admission history.
  Preserve original content on failure, allow manual retry after 30 seconds and
  automatic retry on a later open after 15 minutes; successful bodies have no TTL.
- Share connection-bound public fetch transport with saved images, resolve links
  before sanitizing, and authorize image saves against either retained body.
- Local full suite: 358 tests passed, including unchanged Google Reader conformance.
  Two additional regressions passed in subsequent focused hook/database runs.
  Browser acceptance and CI deployment review are separate gates; no production
  resources changed or migrations reversed in this session.

## 2026-10-28 — Limit automatic article fetching to short feed bodies

Automatic-on-open fetching applies only below 500 normalized readable characters
in the retained original feed HTML. Empty text qualifies; the threshold is strict.
`AUTOMATIC_FULL_CONTENT_TEXT_LIMIT` in core's `article/content-policy.ts` is the one
place to tune it. The service computes eligibility, returns it to the web reader,
and independently skips automatic API requests for longer bodies without admission
or fetching. Manual fetching remains available at any body length. Markup, image
URLs, whitespace, and encoded entities do not inflate the readable-text count.

## 2026-10-28 — Reader body tabs and immediate loading feedback

Replace the content-switch button with Mantine outline Fetch article/Original feed
tabs. Automatically eligible articles initially render a loader in the fetched
panel, including before the automatic mutation starts, rather than flashing the
feed body. Original feed remains available during loading. Longer articles start
on Original feed; choosing Fetch article invokes the existing manual fetch path.
Cached content switches without network work. Twenty-seven focused reader/hook
tests pass, including keyboard tab selection, pending switching, and manual fetch.

## 2026-10-28 — Full feed bodies have no reader fetch option

Supersedes the earlier manual-fetch exception for longer bodies: at or above the
readable-text threshold, hide the content tabs and every fetch/retry control and
render original feed content directly, even if an older fetched copy is cached.
Short/empty bodies retain the tabbed reader. This is a reader UI policy; the
existing internal manual API remains unchanged.

## 2026-10-28 — Approve full-content reader UI for commit

User approved the final reader behavior: Fetched article / Original outline tabs
for short or empty feed bodies, immediate loading feedback, and no fetch controls
for bodies at or above the 500-character threshold. Implementation is committed
locally; remaining browser-scenario acceptance and CI migration/release review
stay open in OpenSpec. No production deployment was requested.

Final pre-commit validation: all 371 tests across 43 files pass, including unchanged
Google Reader conformance; lint and web/Lambda builds pass.

## 2026-10-28 — Recover partially applied full-content migration on DSQL

- Deploy run 40684982812 failed before Lambda publication: migration 0005 statements
  0–7 committed; statement 8 failed with SQLSTATE 0A000, “ALTER TABLE ADD COLUMN
  with constraint not supported.” The rejected statement added admission history
  with inline DEFAULT and NOT NULL; the version column would have the same issue.
- Keep the original migration file and checksum immutable. The DSQL runner emits
  nullable ADD followed by SET DEFAULT for these two specific historical columns.
  Duplicate nullable ADDs on replay are accepted only with a matching catalog type.
  Wrong types and unrelated errors remain fatal; the journal is written only once
  all statements succeed.
- New migration 0006 removes the two NOT NULL constraints on Postgres. The core
  service handles NULL history/version as empty/zero for old DSQL settings rows.
- Added recovery tests for fresh/partial databases, interruption between ADD and
  SET DEFAULT, journaled reruns, wrong-type rejection, and legacy NULL state.
  Committed the recovery fix and a migration-authoring checklist covering generated
  SQL review, NULL/default semantics, fresh/existing/partial-schema tests, checksum
  preservation, and migration-before-code deployment order. All 20 focused tests,
  affected typechecks, and lint pass. No production SQL, deploy rerun, or manual
  apply performed.

## 2026-11-02 — One history entry per reading session

Opening an article or Saved image from a browsing surface pushes one entry; article
j/k and next/previous replace it. Browser Back, reader Back, and Escape return to the
opening surface, retaining filter/sort and Swipe position. Forward reopens the final
article. A shell-owned navigation helper stores validated, versioned origin metadata
on history entries so refresh retains the return policy. Direct-link reader close
replaces with the parent stream rather than guessing from history length; native Back
remains native. A global React back-handler registry is unnecessary for the current
shell-owned route tree. No API, persistence, or infrastructure contract changes.
## 2026-11-05 — Dark palette tightening and Mantine-theme-first styling policy

Dark-scheme surfaces moved to the app's `neutrals` ramp: the page background is
`#17171b` (`neutrals-8`, already the runtime `theme-color`) instead of Mantine's
default `dark-7` `#242424`, and reading-content code blocks get a semantic
`--sparkle-surface-code` token (`#242424` light / `#222228` dark) so `<pre>` blocks
stand out against the page in both schemes. Colors are emitted by a
`CSSVariablesResolver` in `themes.ts` and wired through `MantineProvider`; the only
hand-written CSS (`.reading-content pre`, raw article HTML) consumes the token and
carries no color values. Standing policy, documented in `docs/05-frontend.md`
"Styling policy" and AGENTS.md: styling MUST go through Mantine theme configuration
first; custom CSS rules are a last resort for targets theme configuration cannot
reach and must never hardcode colors. Light scheme unchanged. No API, persistence,
or infrastructure contract changes.

## 2026-11-04 — Scheme-aware accent shades, large-screen root scale, sidebar sans experiment

Dark-mode accent rendering was light-first: the theme used a scalar
`primaryShade: 6`, so emphasis text (NavLink active labels, light buttons, badges)
sampled a mid-dark shade that measured as low as 2.88:1 (scarlet) on the dark page,
and selected rows painted flat near-black ramp values (`accent-9`). The theme now
uses `primaryShade: { light: 6, dark: 4 }` with dark overrides for
`--mantine-color-accent-filled`/`-filled-hover` (shades 6/7, white text), and the
resolver emits semantic tokens (`--sparkle-accent-tint-strong`, `--sparkle-accent-tint`,
`--sparkle-accent-strong`) consumed by `.entry-row`, `.article-card`,
`.card-placeholder`, and `.site-title:hover`; selected surfaces in dark are 22% accent
tints over the page instead of flat ramp values. Numeric floors (emphasis ≥ 4.5:1,
fill ≥ 3:1, selected tint ≥ 1.2:1) are enforced by `apps/web/test/themes.test.ts`.
Added the `persimmon` (orange) preset without touching stored `themeId` values, and
Settings swatches now preview each preset in the resolved scheme's emphasis shade.
On viewports ≥ 1600 CSS px the root font size rises to 112.5% of the user's default
so all rem-based type, spacing, and shell chrome scale together; article bodies are
rem-based, and the mobile 16px input floor is intentionally exempt. The sidebar now
renders in the sans-serif face (DM Sans) with monospace unread counts — an explicit
experiment the user reviewed and approved locally on 2026-11-04. Frontend only; no API,
persistence, or infrastructure contract changes.

## 2026-11-04 — Saved images release gate closed

Saved images are deployed and functioning in production. The CI Terraform plan and the
additive DSQL migration ordering were reviewed before publication; existing databases
migrate ahead of Lambda publication, and rollback retains the service cleanup
safeguards, schema, and stored images. No manual production apply was needed. This
closes the last open task (6.3) of OpenSpec `save-article-images` and the roadmap's
Saved-images release gate; the change is ready to archive (spec sync pending there).

## 2026-11-04 — Full article content accepted and release gate closed

Full article content is deployed and functioning in production: manual Load full
article and automatic-on-open fetching for feed bodies under the 500-character
readable-text threshold, with cached extraction, cooldowns, per-user budget, original
content preserved for Google Reader, and saved-image authorization on fetched bodies.
The user confirmed the deployed behavior, closing the remaining browser-acceptance and
CI migration/deployment review tasks (3.3–4.4, 5.3) of OpenSpec
`fetch-full-article-on-open`. The change is archived with its `full-article-content`
spec synced. The browser-acceptance gate itself was obviated by production
confirmation; no new release gates remain for this change.

## 2026-11-05 — Preference ownership split (accent theme vs. color scheme)

Accent preset changes appeared not to stick. Three causes, all fixed in the web app.
`<JotaiProvider>` was mounted without a `store` prop, and jotai's provider creates its own
store in that case, so `applySettings`' `getDefaultStore()` writes went to a store no
component subscribed to: fetched settings silently rewrote the `sparkle.ui` cache without
ever reaching the UI, which is why a preset only appeared on the load *after* it was
saved, and why settings looked like they refused to save at all on a fresh device. The
app now runs on one explicit module-level `appStore` handed to the provider.
`isThemeId` was also a hand-written allowlist listing five of the six presets, so
`persimmon` (saved correctly to `user_settings.data`) was discarded on every load and the
app fell back to blue; it now validates against the `THEME_DEFS` catalog itself. Finally,
`colorScheme` was being written to and read back from `user_settings`, so a stale server
value overrode the device's local choice and silently undid every topbar light/dark
toggle; it is now device-local only. Ownership is therefore explicit: account-level
prefs (`themeId`, `markReadOnOpen`, `sidebarUnreadOnly`) live in `user_settings` and
follow the user across devices; device-level prefs (`colorScheme`, `storyPresentation`,
`sidebarOpen`, `collapsedFolders`) live in `sparkle.ui` localStorage only. `themeId` is
still cached in localStorage as a first-paint hint, but the fetched value always wins, so
the DB remains authoritative. Web only; no API, schema, or greader contract change.

## 2026-11-05 — Sidebar filter test follows the visible button label

Changing the sidebar filter trigger from an icon-only action to an icon-and-text
button changed its accessible name from `feed list options` to `filter`. Updated
the existing role/name query to match the visible label, retaining the interaction
assertion that enabling unread-only hides read feeds. No application behavior changed.
Validation: all 426 tests across 47 files pass with `TEST_DATABASE_URL` set to the
local Postgres test database, including API and GReader conformance suites; Biome
passes for the changed test.

## 2026-11-07 — Subscribe bookmarklet and web-only origin-root discovery

Added a separate Settings Subscribe bookmarklet opening an app-owned popup. Discovery
is read-only; only explicit confirmation creates a subscription with the optional
custom title and owned folder. Success stays visible; Cancel writes nothing and closes
the window where permitted. The manual Subscribe dialog keeps its single-submit flow,
now discovering before creation. Both surfaces offer the requested “Use RSSFinder.com”
label pointing to `https://rssfinder.app/?q=<encoded original source URL>` after feed
failures; Sparkle does not contact that service automatically.

The new authenticated `POST /api/v1/subscriptions/discover` reuses single-page discovery
with a web-only wrapper: try the source, then its original origin root on no-feed or
upstream failure. Preserve scheme/subdomain/port, deduplicate fetched roots/candidates,
limit each stage to the existing three candidates, and cap the entire attempt at 20
seconds (ten seconds per request, including response bodies). Google Reader and final
subscription creation retain their original discovery defaults. A feed disappearing
after confirmation cannot cause a fallback subscription to a different homepage feed.
No schema, Terraform, or Google Reader API changes. The existing shared outbound-fetch
address guard/byte cap backlog remains open.

Authentication preserves a narrowly validated `/subscribe` return destination through
sign-in and permanent-password setup. Tests found that wouter's public `useSearch`
partially decodes nested URL values; the new subscription/Login flow uses the raw browser
search hook to preserve source query parameters and fragments across sign-in.

Browser acceptance used intercepted API/publisher fixtures in Chromium: installed
bookmarklet opens a 530-by-560 requested popup (530-by-559 measured inner viewport),
no reader chrome; title/folder confirmation, success/Close, Cancel without writes,
signed-out return, duplicate feedback, section/homepage feed responses, both RSSFinder
links with original query/fragment, error clearing/retry, named-window reuse with reset
fields, keyboard tab order, light and dark layouts, and 375px phone width without
horizontal overflow all pass. Core/API fixtures separately exercise actual page-first
and root fallback behavior, deadline cancellation, no preview writes/refresh hook,
folder ownership, duplicate immutability, and the normal first-fetch hook. Publisher
CSP/popup policies can still block bookmarklets; no browser-policy bypass is attempted.
Implementation remains local; no deployment in this session.

Validation: all 473 tests across 50 files pass against disposable Docker Postgres,
including all 15 Google Reader conformance tests. `pnpm lint`, `pnpm typecheck`,
`pnpm build:web`, `pnpm build:lambdas`, and `git diff --check` pass. OpenSpec strict
validation passes; all 17 implementation/acceptance tasks are complete.
Main `feed-subscription` and `user-auth` specs are synced; OpenSpec change archived as
`2026-11-07-add-subscribe-bookmarklet`.

## 2026-11-11 — Main-app icons reuse the public-site favicon

The reader's HTML now links an exact copy of the marketing-site SVG, a multi-size
16/32/48px ICO fallback, and a 180px Apple touch icon. The web manifest supplies
Sparkle RSS branding, root scope/start URL, standalone display, 192/512px PNG icons,
and a separate 512px maskable icon. Raster assets were rendered directly from the
SVG with Sharp; touch/app icons flatten onto the original `#111114` background.
The maskable variant scales the artwork to 80% with a centered 6.4-unit inset in
the original 64-unit viewBox, keeping all foreground artwork inside the safe circle.
No new dependency or service worker is needed; the offline-shell backlog stays open.

Validation: visually inspected the maskable asset; checked generated dimensions,
opaque app/touch backgrounds, ICO entries, source SVG equality, and built asset
references. `pnpm lint`, `pnpm build:web`, and `git diff --check` pass.
Implemented locally; no deployment in this session.


## 2026-11-20 — Feed fetching opt-out and short-body publisher action

- Confirmed per-user/per-feed scope: `subscriptions.fetch_full_articles`, nullable
  with separate true default and NULL-as-enabled semantics. Migration 0007 is
  forward-only; boolean duplicate recovery verifies catalog type `bool`.
- Disable both manual and automatic on-demand fetching before claims/budget writes;
  always display original RSS content, retaining extracted copies for re-enable.
  An already-admitted request may finish, but its completion projection rechecks policy.
- Use the existing Edit feed modal and React Query state, including article-content
  cache refresh and a subscription guard against late successes. Native clients,
  ingestion, and off-feed Read Later extraction retain existing behavior.
- Proposed and implemented short-body threshold: fewer than 500 readable Unicode
  characters in the body actually displayed, including empty content. Center the
  filled primary/accent “View full post…” link below content; keep the corner link.
- Verification: all 517 tests pass with Docker Postgres, including unchanged Google
  Reader conformance; lint, typecheck, and production web/Lambda builds pass.
  Headless Chromium confirms opt-out persistence, retained-content re-enable,
  Saved/Read Later consistency, dark/light and purple accent, and mobile touch.
- Browser acceptance caught portal click bubbling into the sidebar navigation link.
  Isolate feed menu/edit-dialog clicks without preventing their native control
  behavior; a nested-link editor regression test covers it. No deployment.


## 2026-11-20 — Article navigation on HTTP LAN development URLs

Testing from another device exposed a pre-existing navigation dependency on
`crypto.randomUUID`, unavailable on plain HTTP LAN origins. Clicking an article threw
before changing the route, while localhost (a secure-context exception) worked.
Use 128 random bits from `crypto.getRandomValues` for the history correlation ID;
this preserves reader-session semantics without requiring HTTPS for local testing.
A regression test removes randomUUID and verifies opening and distinct session IDs.


## 2026-11-20 — Feed fetching release approval

User acceptance passed for feed opt-out and the short-body publisher button, including
the HTTP LAN navigation follow-up. Synced `feed-subscription` and `full-article-content`
main specs and archived the completed 14-task change at
`openspec/changes/archive/2026-11-20-disable-feed-article-fetching`.
Release authorized through the main-branch CI pipeline; migration 0007 must complete
before existing Lambda code updates. No manual production Terraform apply.


Release `126b340` deployed successfully through [CI](https://github.com/rewdy/sparkle-rss/actions/runs/44768874750).
Migration 0007 completed before Lambda updates, then web assets were published.
The live production shell and JavaScript returned 200; the deployed bundle contains
both Fetch full articles and View full post controls. No manual production apply.

## 2026-11-27 — Retire Swipe presentation

The stream selector offers List and Cards. The device-local presentation key is
retained and legacy Swipe and Feed values are rewritten to List. Old numeric story
URLs for recognized streams are replaced with their parent URLs, preserving applicable
filter, sort, and history state. Legacy reader origins still use browser Back so
Forward can reopen the last article. Saved keeps its mixed library and sort-only URL.

The pending OpenSpec `add-image-focal-point` task 4.2 names StoryView. If applied after
Swipe removal, reconcile that task to cover the surviving List and Cards surfaces.

## 2026-11-27 — Finish a channel inside the reader

Today, Unread, and All use a dedicated completion route within the existing reader
history entry. It gives Next and Previous a natural sequence and keeps the return
link on the same surface as the message. The route carries the last article ID for
Previous after refresh. Reader-driven pagination shares the channel's infinite
query and requires successful cursor exhaustion before showing completion.

## 2026-11-27 — Account home view

The web settings endpoint stores `homeView` in the existing per-user JSON.
The authenticated root waits for settings and replaces itself with the chosen
stream's canonical URL so reader history can record a concrete origin.
The sidebar promotes that stream while preserving the relative order of other
links. A successful save updates the shared settings cache immediately, and
successful sign-in clears any settings cached before the new session.

## 2026-11-27 — Keep service integration tests with core

pnpm rejected the workspace typecheck cycle between core and db in both CI and
deploy. Core imports the schema and database types from db. The only reverse
dependency came from db-hosted integration tests that exercised core services.
Those four suites now live in core and still run against the db package's real
migrations. Schema and migration tests remain in db.

## 2026-11-28 — Gate deployment on the complete CI run

Run verification and production deployment in one GitHub Actions workflow.
The main-only deploy job depends on successful lint, typecheck, tests, build,
and Terraform validation, including for direct pushes to main. It reuses the
Lambda artifact built by verification, then creates and applies one production
Terraform plan. This avoids duplicate quality checks and prevents deployment
from starting when any verification step fails. Docs-only pushes to main skip
the workflow, matching the previous deploy path filter. Lambda ZIP entries use
a fixed timestamp so deployment plans track source changes instead of build time.

## 2026-12-13 — Use the standard pull request event for live plans

GitHub began blocking `pull_request_target` by default for public repositories.
The live Terraform workflow now uses the ordinary `pull_request` event and the
existing plan role's `pull_request` OIDC subject. Only same-repository PRs can
assume that role; a PR from another repository fails the required plan check,
so it cannot merge without being replanned from a branch in this repository.
This avoids a repository-specific GitHub Actions exception and keeps the plan
automatic for normal PRs.

## 2026-12-14 — Size inline video with the reader's article styles

Use the article body's existing responsive image rule for native video. The
width cap and automatic height handle both publisher dimensions and dimensions
available after metadata loads, including in previously stored HTML. Chromium
fixtures at 320px and 1440px confirmed that the scoped rule resolves the overflow
with the existing ScrollArea configuration.


## 2026-12-17 — Personal Inbox rules

- Add user-owned exclusion rules and a first-party Inbox that includes every
  subscribed article unless an enabled rule matches. Complete streams, Google
  Reader membership/totals, read/star state, Saved, and Read Later are unchanged.
- Scope rules to all feeds, selected feeds, or current folder membership; combine
  flat conditions with all/any. No ordering, include overrides, or automatic state
  actions. Match original feed text/word count even when fetched full content is
  available. Distinguish body image markup from stored splash presence.
- Evaluate on query rather than materializing flags at ingest, preserving immediate
  historical behavior without backfill. Shared TypeScript matching avoids DSQL
  extensions and SQL/text-normalization drift. Scans use bounded keyset batches,
  complete visible pages, exact counts/preview, and owned included-ID bulk reads.
  A failed bulk read can leave completed batches; retries are idempotent under the
  current rule snapshot. Missing scope targets remain inert and visible to owners.
- Store versioned definitions in additive inbox_rules migration 0008. Index rewrite
  is tested for ASYNC; fresh/repeat Postgres migrations pass. No live DSQL claim is
  made: deploy through migration-before-Lambda CI, retaining table/data on rollback.
- Validation: 579 tests across 55 files, including Google Reader conformance,
  pass. Lint, workspace types, web/Lambda builds, and strict OpenSpec validation
  pass. Chromium tested article-started drafts, preview/save/exclusion/reload,
  Escape return, disable/edit/delete, second-account isolation, and 320px layouts
  in light/dark without horizontal overflow or page errors. The seed database was
  isolated from development and production.
- Performance fixture: 3,000 owned entries, no rules versus one rule excluding
  2,970 entries. No-rule list/preview/count/mark-read: 3/92/41/94 ms and
  7/32/35/50 queries; enabled-rule equivalents: 125/159/155/179 ms and
  35/32/35/36 queries. These are local Postgres numbers, not production DSQL
  latency. Both are below the 29-second deployed API limit; account growth and
  cloud round-trip costs remain the principal scan trade-off.
- Implementation is ready for a review PR; no production apply/deployment in this
  session. Existing home choices and specialized channel-end coverage stay as-is.
