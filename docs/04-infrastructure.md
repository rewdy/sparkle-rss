# 04 — Infrastructure (Terraform) & Delivery

## Terraform layout

```
tf/
├─ modules/
│  ├─ dns/          # Route53 zone lookup, ACM certs (us-east-1 for edge): app hostname
│  │                # AND apex+www for the marketing site, DNS validation
│  ├─ web/          # S3 bucket + OAC, CloudFront distribution,
│  │                # CloudFront Function (SPA fallback), response-headers policy
│  ├─ site/         # Static S3 + CloudFront for apps/site at the apex (www redirect)
│  ├─ auth/         # Cognito user pool, app client, hosted-UI domain, groups
│  ├─ api/          # HTTP API v2 (routes, JWT authorizer), Lambda(s),
│  │                # execution roles, log groups, alarms
│  ├─ ingest/       # EventBridge Scheduler, SQS queue + DLQ + redrive,
│  │                # orchestrator & worker Lambdas, roles, private media bucket
│  ├─ db/           # Aurora DSQL cluster + IAM policy wiring
│  └─ github-oidc/  # GitHub OIDC provider lookup or creation
├─ variables.tf        # THE single fork config: app_domain, deploy_site,
│                      # site_domain, allow_signups, prefixes, repo
├─ main.tf             # module composition + inline S3 backend block
├─ terraform.tfvars    # committed defaults (no secrets)
```

Conventions:

- **State**: single state at the `sparkle-rss/prod/terraform.tfstate` key in the
  `drewmey--devops-tf-state` bucket, `use_lockfile = true` — no DynamoDB lock table.
  The S3 backend is configured inline in `tf/main.tf`, so `terraform plan`/`apply` just
  work with no flags, env vars, or backend files. Forks edit those backend fields to use
  their own bucket.
  One root module (`tf/`) is live; there is no separate dev environment — the ephemeral
  `tf/envs/dev` spike env from bring-up has been removed (its resources were destroyed).
  Gotcha from
  bring-up: keep the `terraform { backend "s3" {} }` block intact — losing it silently
  pins runs to local state (see decisions.md).
- **Provider pinning**: `aws ~> 6.x`, pinned per-module via `.terraform.lock.hcl`.
- **Region**: app region configurable (default `us-east-1` to keep edge certs simple).
- **Lambda packaging**: CI runs `pnpm build:lambdas` (esbuild →
  `dist/api.zip`, `dist/orchestrator.zip`, `dist/worker.zip`, arm64, Node 22 runtime);
  Terraform references the zips with `source_code_hash` for change detection. No
  `archive_file` magic — explicit artifacts.
- **Secrets**: one Secrets Manager secret (`sparkle/prod/hmac-key`) read only by the
  `api` function. DSQL needs none (IAM auth).

Lambda ZIP entries use a fixed timestamp so rebuilding unchanged source does
not create false `source_code_hash` diffs and unnecessary Lambda deployments.

## Resource inventory

| Module | Resources |
| --- | --- |
| dns | Route53 zone (or data-source an existing one), ACM certs + DNS validation for the app hostname, apex+www, and `auth.<root>` (all certs in us-east-1) |
| web | S3 bucket (private, OAC-only), CloudFront distribution (S3 + API GW origins, `/api/*` no-cache behavior, SPA rewrite function, security headers policy — CSP, HSTS 1y + includeSubDomains, X-Frame-Options DENY, nosniff, referrer-policy; verified live 2026-08-24, compression) |
| site | S3 bucket (private, OAC-only), CloudFront distribution (S3 origin only), security headers policy (CSP incl. Google Fonts, HSTS), CloudFront Function: www→apex 301 redirect + pretty-URL→index.html rewrite; A/AAAA alias at apex and www |
| auth | Cognito user pool (sign-up disabled), public user-pool client with service password auth (no secret), one-hour access/ID tokens and seven-day refresh tokens; hosted-login domain/branding remain Terraform-managed but the web app authenticates through the API; admin-created users are ops, not IaC |
| api | HTTP API `{proxy+}` routes: `/api/auth/*` (no authorizer; first-party Cognito sign-in/recovery), `/api/greader.php/*` (no authorizer), `/api/v1/*` (Cognito JWT authorizer scoped by audience); `api` Lambda arm64 Node 22 (512 MB / 10 s), env `QUEUE_URL` + `sqs:SendMessage` on the ingest refresh queue — a successful subscribe (web, OPML import, or GReader client) enqueues the new feed immediately so it refreshes within seconds instead of waiting for the 5-minute schedule; default-route throttling 25/s rate / burst 50 (confirmed live 2026-08-24); structured access logs; 5xx/throttle alarms |
| ingest | EventBridge Scheduler `rate(5 minutes)` → orchestrator Lambda (256 MB / 60 s); SQS standard queue (visibility 120 s, redrive maxReceiveCount 5) → worker Lambda (512 MB / 60 s, reserved concurrency 10); private S3 media bucket with worker write access; exposes refresh queue URL/ARN and media bucket outputs consumed by the api module; DLQ depth alarm; DLQ redrive console for ops |
| db | Aurora DSQL cluster; IAM policy granting `dsql:DbConnect` to each Lambda role |

## CI/CD (GitHub Actions)

Ordinary pull request checks use offline Terraform validation with no AWS
credentials. The shared `gitlab-aws-infra` stack owns the live plan role.
The default production state key remains the same. If Terraform reports a
backend configuration change after the handoff, run `terraform -chdir=tf init
-reconfigure` to adopt the new workspace discovery prefix.


### Reviewing a live Terraform plan

For same-repository pull requests, the `pull_request` workflow builds the candidate revision
without AWS credentials, then runs Terraform automatically against that PR's
full head SHA. It rechecks that the PR remains open at the same SHA before
requesting AWS credentials. The `terraform-plan` check is required by branch
protection, so a PR cannot merge until its plan succeeds.

The workflow uses the ordinary `pull_request` event so public forks do not need
a repository-level Actions exception. A PR from another repository cannot use
this repo's AWS plan role; its required plan check fails, so it cannot merge
without being opened from a branch in this repository.

The plan runs automatically and its full output appears in the required
`live Terraform plan / terraform-plan` check summary and job log. The plan role
is configured by the repository variable `TF_PLAN_ROLE_ARN`; `AWS_REGION` is
also a repository variable. The job does not require a manual approval or a
diagnostics encryption key. Terraform failures fail the required check.

On pushes to `main`, the deploy job runs only after the full `verify` job
succeeds. This includes direct pushes if branch protection is ever disabled.
The job uses the Lambda and marketing-site artifacts from verification, creates
a fresh production plan, and applies that exact plan. A CI failure skips deployment. The deploy
role is configured by `AWS_DEPLOY_ROLE_ARN`. To use this workflow in a fork,
configure the fork's GitHub OIDC trust and these role/region repository
variables for its AWS account.

The shared `gitlab-aws-infra` stack owns `sparkle-rss-github-deploy` and its
AWS-managed `AdministratorAccess` attachment. The role accepts only the exact
Sparkle OIDC identity for protected `main`. Sparkle uses the existing role ARN
for CI and DSQL authorization. Deployment uses no static AWS keys.

```
ci.yaml (pull_request + push to main; docs-only main pushes are skipped)
  verify: install → lint → typecheck → tests → build → Terraform fmt/validate
  deploy (push to main only; needs successful verify):
    download verified Lambda and site artifacts → OIDC assume deploy role
    Terraform init → plan → apply that exact plan
    DB migrations → web/site assets + CloudFront invalidations
```

Deploy order in the pipeline: `terraform apply` (Lambdas + everything else) → DB
migrations → web assets → site assets. Lambda-first is safe because migrations are
forward-only and additive; a schema change that the *old* Lambda must survive is not a
thing here (one deploy ships code + schema together).

## Operational runbook essentials

| Task | How |
| --- | --- |
| Create a user | `aws cognito-idp admin-create-user --user-pool-id … --username <email>` then share temp password; first sign-in at `/login` asks the user to set a permanent password; user sets API token in settings UI |
| Web authentication | SPA posts to same-origin `/api/auth/*`; refresh token is held in a Secure, HttpOnly, SameSite=Strict cookie for seven days; password recovery uses Cognito-delivered codes |
| Revoke a NetNewsWire device | Settings UI → delete token row |
| Inspect failed feed refreshes | `feeds.last_error`, DLQ + alarm; replay via SQS console redrive |
| Rotate HMAC key | Rotate secret value; forces all clients through ClientLogin again (tokens derive from token hashes, so API tokens stay valid — document exact semantics at implementation time) |
| Destroy everything | `terraform destroy` (DSQL cluster deletion protection off first) — full teardown possible since no VPC residue |

## Cost model (personal scale, monthly)

Assumptions: 1–3 users, ~100 feeds refreshed hourly-ish, ~50k API requests/mo, ~2 GB data.

| Service | Est. cost |
| --- | --- |
| Route53 zone + queries | ~$0.90 |
| ACM | $0 |
| CloudFront (~20 GB egress) | ~$2 |
| S3 (static assets) | <$0.50 |
| Cognito (Lite tier ≤10k MAU) | $0 |
| API Gateway HTTP API | ~$0.05 |
| Lambda (arm64, free tier mostly covers) | ~$0–1 |
| EventBridge Scheduler | $0 (free tier) |
| SQS | <$0.01 |
| **Aurora DSQL** (storage + requests, zero idle compute) | ~$1–5 |
| CloudWatch logs + alarms | ~$1–3 |
| **Total** | **≈ $5–12/mo**, near-$0 when idle |

Compare: cheapest FreshRSS-capable VPS ≈ $4–7/mo but requires server upkeep. The premium
here buys zero maintenance, not scale.

## Explicit image saves (2026-10-10)

The API Lambda media policy grants `s3:PutObject` only on the existing private
bucket's `media/*` prefix, in addition to its existing reads. Image writes use
conditional creation (`If-None-Match: *`) so content-addressed objects stay immutable.
The bucket stays private; delivery uses authorized short-lived signatures. No new
persistent AWS resources or manual applies are needed. The PR CI plan is the infrastructure review gate.

On an existing deployment, the pipeline runs additive database migrations before
Terraform publishes new Lambda code, then repeats the idempotent migration runner
after apply for first-time provisioning or a replacement cluster. Migration failure
stops the Lambda update. For rollback, restore the prior web UI while retaining the new media cleanup
protections in the services: older unsubscribe/orphan cleanup removes all media
associations and would discard saves. Keep additive columns, rows, and private
objects; never reverse this migration or drop these resources.
