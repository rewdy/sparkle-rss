# Restrict Terraform plan access

## Problem

The pull-request plan workflow checks out candidate code and can assume an AWS role when configured. The role allows Cognito writes through `cognito-idp:*`, account-wide secret value reads, and access to Terraform state that contains Google Reader HMAC material. The plan step also pipes Terraform output through `tee` without preserving Terraform's failure status.

[PR workflow](../../.github/workflows/ci.yaml) · [Plan role policy](../../tf/modules/github-oidc/main.tf) · [Terraform root](../../tf/main.tf)

## Scope

- Keep ordinary PR checks credential-free. Gate any live-state plan behind trusted execution and review of the exact candidate revision.
- Scope OIDC trust to the approved execution context, state reads to the required objects, and AWS actions to the explicit reads needed by Terraform. Account for sensitive state directly when deciding who may run plans and view output.
- Preserve Terraform's exit status while retaining useful job summaries. Keep Terraform as the source of truth for persistent permissions.

## Acceptance

- Ordinary PR verification runs without AWS credentials. An approved plan can refresh its required resources.
- The plan role policy excludes Cognito write actions and unrestricted secret reads. Verify the trust and state scopes.
- A failed Terraform plan fails the job and leaves reviewable diagnostics.

## Sequencing

Start here. This change can ship independently of the deployment gate and application fixes.
