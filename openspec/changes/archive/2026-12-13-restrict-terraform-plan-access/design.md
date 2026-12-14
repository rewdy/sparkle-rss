# Design

## Context

Sparkle uses a shared S3 state bucket managed by `gitlab-aws-infra`. The
production state remains at `sparkle-rss/prod/terraform.tfstate`; the plan and
deploy roles keep their existing ARNs. The shared GitHub IAM module follows
the same generated role pattern as its GitLab roles.

## Decisions

1. **Plan the PR revision automatically.** The `pull_request` workflow resolves
   and checks the PR head SHA, builds the Lambda artifacts without AWS
   credentials, checks out that exact SHA, and assumes the plan role only for
   Terraform planning. The plan output is written to the required check summary
   and remains in the job log. A failed or ineligible plan fails the required
   `terraform-plan` check. No manual dispatch or approval step is used. GitHub
   now blocks `pull_request_target` by default on public repositories, so using
   the ordinary event avoids requiring a repository-specific Actions policy.
2. **Keep the plan role read-only for application infrastructure.** The shared
   stack attaches AWS-managed `ReadOnlyAccess`. Its inline guardrails allow the
   configured state read and lock operations while denying unrelated state
   objects, state writes, other secret values, Parameter Store value reads,
   and Cognito writes. `GetSecretValue` is allowed only for the configured
   HMAC secret used by Terraform refresh. AWS IAM simulation verified these
   decisions.
3. **Keep deploy authority on protected main.** The shared stack attaches
   AWS-managed `AdministratorAccess` to the existing deploy role and trusts
   only Sparkle's immutable repository identity on protected `main`. Pull
   request identities cannot assume the deploy role.
4. **Make the main pipeline one dependency chain.** The `ci.yaml` workflow runs
   the full `verify` job for PRs and pushes to main. Its deploy job runs only
   on main and declares `needs: verify`. It downloads the Lambda and marketing
   site artifacts from the successful verification run, then creates and
   applies one saved production plan. This also gates direct pushes if branch
   protection is ever disabled. Docs-only pushes remain skipped.
5. **Make Lambda artifacts reproducible.** ZIP entries use a fixed timestamp.
   Independent CI and PR-plan builds of the same SHA produced matching hashes.
   The first deployment normalized the three already-deployed ZIP hashes; the
   main deployment completed successfully.

## Verification

- Shared infrastructure: `just tf-fmt-check`, `just tf-validate`, and
  `just tf-plan` passed; the plan reported no changes after apply.
- Plan-role simulation allowed the Sparkle state and configured HMAC secret,
  allowed writes to the state lock, and denied unrelated state and secret
  reads, state writes, and Cognito updates.
- GitHub PR #16 passed `verify` and the required live `terraform-plan` check.
  The plan was visible and reported the expected one-time three Lambda updates.
- The push to main passed verification, applied the same saved plan, and
  completed database migrations and asset publication successfully.
- OpenSpec validation passed for all specs and archived changes.
