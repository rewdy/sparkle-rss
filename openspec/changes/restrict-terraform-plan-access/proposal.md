# Proposal

## Why

Sparkle's PR plan role can read sensitive production state and secret values and write to Cognito. Finding #1 calls for credential-free PR checks and a restricted live plan, while the shared infra repository now provides a home for CI identity.

## What Changes

- Move ownership of Sparkle's plan role to `gitlab-aws-infra` with protected OIDC trust, AWS-managed read access, and explicit state and secret restrictions.
- Move Sparkle’s existing deploy role to the shared stack and attach AWS-managed administrator access so infrastructure changes can use new services.
- Replace automatic live PR plans with a protected workflow for an explicitly reviewed commit SHA.
- Preserve failed plan status and provide reviewable diagnostics to authorized operators.

## Capabilities

### New Capabilities

- `terraform-plan-access` covers credential-free verification, protected live plans, and least-privilege access to production state.

### Modified Capabilities

## Impact

Sparkle's workflows, Terraform plan-role resources, and infrastructure docs change. A coordinated companion change in `gitlab-aws-infra` owns the role and policy. The production state stays at its current key. The existing deploy role ARN is preserved. GitHub provider ownership stays with its current stack.
