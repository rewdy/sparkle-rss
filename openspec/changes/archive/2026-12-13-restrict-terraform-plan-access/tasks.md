# Tasks

## 1. Transfer OIDC role ownership

- [x] 1.1 Preserve the existing plan and deploy role ARNs and move their
  configuration into the shared `gitlab-aws-infra` GitHub module.
- [x] 1.2 Attach `ReadOnlyAccess` to the plan role with Sparkle state, lock,
  secret, and Parameter Store guardrails; attach `AdministratorAccess` to the
  deploy role with trust limited to Sparkle's protected `main` identity.
- [x] 1.3 Apply the shared stack, verify role behavior with IAM simulation, and
  confirm a subsequent `just tf-plan` reports no changes. Commit `b636fee`
  records the applied configuration on the shared repository's `main`.

## 2. Add an automatic required PR plan

- [x] 2.1 Run the live plan automatically against the exact same-repository PR
  head SHA, with no manual dispatch or approval step.
- [x] 2.2 Publish the full plan in the required `terraform-plan` check summary
  and job log; ensure Terraform failures fail the check.
- [x] 2.3 Verify the plan check on PR #16 and confirm the displayed plan
  contains the expected one-time Lambda ZIP hash normalization.

## 3. Gate main deployment on verification

- [x] 3.1 Run full CI verification on PRs and main pushes. Make the main-only
  deploy job depend on successful verification, including for direct pushes.
- [x] 3.2 Reuse verified Lambda and marketing-site artifacts and apply the
  saved Terraform plan only after verification succeeds.
- [x] 3.3 Make Lambda ZIP metadata deterministic and confirm CI and PR-plan
  builds produce matching hashes for the same source revision.
- [x] 3.4 Merge PR #16 and verify the main workflow passed verification,
  applied the plan, and completed migrations and asset publication.
