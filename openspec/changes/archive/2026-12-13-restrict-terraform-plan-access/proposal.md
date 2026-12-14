# Proposal

## Why

Terraform changes need to be visible to reviewers before merge, and only the
protected main deployment should have broad AWS write access. The original live
plan role could read sensitive production state and write Cognito; the old
workflow also hid plan details and did not gate main deployment on the complete
CI result.

## What Changes

- Own the existing Sparkle GitHub plan and deploy roles in the shared
  `gitlab-aws-infra` stack, preserving their ARNs.
- Run a live Terraform plan automatically for each same-repository PR revision,
  require that check before merge, and publish the plan in its check summary.
- Keep the plan role read-only for application infrastructure, scoped to the
  Sparkle state, lock, and configured HMAC secret needed to refresh Terraform.
- Run verification on PRs and pushes to main. Deploy from main only after that
  verification succeeds, using the verified build artifacts.
- Make Lambda package hashes reproducible so plans reflect source changes.

## Capabilities

### New Capabilities

- `terraform-plan-access` covers reviewable PR plans, restricted plan access,
  and verification-gated main deployments.

### Modified Capabilities

None.

## Impact

The shared GitLab infrastructure repository owns the existing Sparkle OIDC
roles. Sparkle GitHub Actions workflows and deployment documentation change.
The production Terraform state key and deploy role ARN stay the same. Main
deployments remain automatic; they now wait for the full verification job.
