# Design

## Context

Sparkle uses the shared bucket already managed by `gitlab-aws-infra`, at `sparkle-rss/prod/terraform.tfstate` in `us-east-1`, with native locking. The Sparkle state also tracks the IAM plan role and inline policy. The central GitHub module looks up the account's provider and currently generates a plan/deploy pair with AWS-managed policies. See [proposal.md](proposal.md) for the scope.

## Goals / Non-Goals

The handoff preserves the current plan role name and ARN where ownership checks confirm they match, and keeps a single Terraform owner throughout. The existing deploy role ARN also survives adoption. Provider ownership, application state relocation, HMAC secret redesign, and finding #2 are outside this cutover.

## Decisions

1. **Use a protected manual workflow.** Dispatch from protected `main` using the workflow definition on `main`. Resolve a full SHA without executing candidate code, tie it to the intended PR and display that SHA for review. Require an authorized reviewer to approve the exact SHA and review all code the job will execute. Restrict the dedicated environment to protected `main`. Verify the approved object before obtaining credentials and check out that exact object. Give OIDC permissions only to the approved job. Protect workflow and environment administration. Use the exact Sparkle environment subject and STS audience in IAM after confirming the repository's subject format. Verify the gate works on the current GitHub plan and repository settings before enabling trust. Automatic PR plans currently expose the AWS context to candidate code.
2. **Use AWS-managed service permissions and explicit plan safeguards.** The shared stack grants ReadOnlyAccess to the plan role and AdministratorAccess to the deploy role, following its documented policy model. The plan policy restricts shared bucket listings, denies S3 object reads outside the exact Sparkle state and lock objects, limits object writes to the lock, and confines Secrets Manager value reads to the HMAC secret used by refresh. Bulk secret reads, Parameter Store value reads and KMS direct decryption are denied. Normal AWS resource changes do not require editing a service allowlist. The deploy role retains the same ARN and uses exact repository and main-branch OIDC trust.
3. **Treat the reviewed SHA as trusted with state access.** Terraform and its providers evaluate candidate configuration, and build scripts can also execute candidate code. Review includes provider, module, workflow, and build inputs used by the job. Produce required Lambda and site inputs in the credential-free phase where practical and bind them to the same run and SHA. Keep raw Terraform output out of broadly visible Actions logs and summaries. Publish a sanitized status there and place detailed reviewable diagnostics in a verified access-restricted channel. Use transient files with cleanup, avoid saved plans, and capture Terraform's exit code explicitly before issuing the status summary.

## Risks / Trade-offs

- State exposure → The state contains the Google Reader HMAC key. Reviewers and operators with live plan access must be trusted with it. If the required approval or output controls cannot be verified, leave live planning disabled.
- Managed policy updates → Verify effective state, secret and write denials using the current AWS-managed policy and the inline safeguards. Keep failed refreshes visible.
- Existing sessions → Removing trust stops new sessions. Revoke or account for active sessions before proceeding with the handoff.

## Migration Plan

1. Confirm live role, inline policy name, Terraform addresses, backend, identity format, and environment capabilities. Stage Sparkle changes that remove the automatic PR plan and close existing plan-role trust. Apply through the normal Sparkle deploy process and verify the old context is denied. Account for outstanding sessions.
2. Pause conflicting applies during the handoff. Back up state through approved protected storage. Detach both roles and their inline policies from Sparkle state without destroying them. Adopt both roles and the plan policy into the shared stack. Attach AdministratorAccess before deleting the legacy deploy inline policy. Verify that Sparkle and DSQL reference the same deploy ARN. Review both plans for unintended IAM replacement, other project changes, or application changes. Remove Sparkle's stale plan output and references. Keep trust closed during adoption.
3. Apply the exact protected-environment trust from the central repository using its local administrative workflow. Verify the gate and diagnostics access, then enable the Sparkle dispatch workflow and test it against the current stack.
4. On failure, keep or restore closed trust and pause live plans while repairing ownership or policy. Preserve credential-free verification and confirm only one Terraform stack owns each IAM object before retrying.
