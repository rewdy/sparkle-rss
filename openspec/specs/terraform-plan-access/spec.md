# Terraform Plan Access Specification

## Purpose

Make production Terraform changes reviewable on pull requests while restricting
AWS permissions and ensuring only fully verified main revisions deploy.

## Requirements

### Requirement: Pull requests receive an automatic live plan

Sparkle SHALL build and plan the exact head revision of every same-repository
pull request without requiring a manual workflow action. A pull request from a
different repository SHALL fail the required plan check because it cannot use
the repository's AWS plan role.

#### Scenario: Pull request is opened or updated

- **WHEN** a same-repository pull request targeting `main` is opened or its head
  commit changes
- **THEN** the workflow builds that head commit's Lambda artifacts and runs a
  live Terraform plan against the same full commit SHA

#### Scenario: Pull request head advances during a plan

- **WHEN** the pull request head changes before the plan obtains AWS credentials
- **THEN** the workflow does not plan a different or stale candidate SHA

#### Scenario: Pull request comes from another repository

- **WHEN** a pull request's head repository differs from the base repository
- **THEN** the required `terraform-plan` check fails without assuming the AWS
  plan role

### Requirement: The live plan is visible and required for merge

The live plan SHALL publish its complete output in the `terraform-plan` check
summary and job log. The check SHALL be required for merging pull requests.

#### Scenario: Plan succeeds

- **WHEN** Terraform completes a plan successfully
- **THEN** reviewers can read the plan from the pull request's Terraform check
  and the required check succeeds

#### Scenario: Plan fails

- **WHEN** Terraform initialization or planning fails
- **THEN** the required check fails and the failure is visible in the job log
  and check summary

### Requirement: The plan role cannot modify application infrastructure

The shared infrastructure stack SHALL own Sparkle's existing plan role. The
role SHALL use AWS-managed `ReadOnlyAccess` and permit only the state, lock, and
configured secret operations required for Terraform refresh. It SHALL NOT
write application state or AWS resources.

#### Scenario: Plan refreshes Sparkle production

- **WHEN** the PR workflow runs a live plan
- **THEN** the role can read Sparkle's configured production state and HMAC
  secret and can create and release that state's lock

#### Scenario: Plan requests access outside its scope

- **WHEN** the plan role requests another state object, a secret other than the
  configured HMAC secret, a production state write, a Parameter Store value,
  or a Cognito write
- **THEN** AWS denies the request

### Requirement: Main deployment waits for complete verification

The main-branch deployment SHALL run only after the full `verify` job succeeds
in the same workflow. This dependency SHALL also apply to direct pushes to
`main`.

#### Scenario: Main verification succeeds

- **WHEN** a push to `main` passes lint, typecheck, database-backed tests,
  build, and Terraform validation
- **THEN** the deploy job runs automatically using the Lambda and marketing
  site artifacts from that verification run

#### Scenario: Main verification fails

- **WHEN** any required verification step fails or is skipped
- **THEN** the deploy job does not obtain AWS credentials or apply changes

#### Scenario: Main deployment applies infrastructure

- **WHEN** the deploy job obtains AWS credentials
- **THEN** it creates and applies one saved Terraform plan using the protected
  main deploy role

### Requirement: Lambda archive hashes are reproducible

Building unchanged Lambda source SHALL produce identical ZIP artifacts across
independent workflow runs.

#### Scenario: Same source is built more than once

- **WHEN** CI and the PR-plan workflow build the same commit
- **THEN** the corresponding Lambda ZIP hashes are identical
