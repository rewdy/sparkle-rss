# Terraform Plan Access

## Purpose

Provide reviewable production Terraform plans while limiting access to sensitive Sparkle infrastructure and state.

## ADDED Requirements

### Requirement: Ordinary verification is credential-free

Sparkle SHALL run ordinary pull request verification without AWS credentials or production state access.

#### Scenario: Pull request checks run

- **WHEN** a pull request is opened or updated from the same repository or a fork
- **THEN** ordinary checks can build and validate Terraform offline, and cannot obtain the live plan role

### Requirement: Live plans require approval of an immutable candidate

Sparkle SHALL run live plans only from a trusted workflow after an authorized operator approves the exact candidate commit. Access to detailed results SHALL be limited to authorized operators.

#### Scenario: Approved revision runs

- **WHEN** an authorized operator approves the full commit SHA presented by the trusted workflow
- **THEN** the workflow plans that SHA even if the source branch moves before execution

#### Scenario: Approval or execution context is invalid

- **WHEN** approval is missing, the candidate cannot be resolved and verified, or the request runs outside the configured trusted context
- **THEN** the job does not obtain AWS credentials or access production state

### Requirement: Production plan permissions are limited

The shared infrastructure stack SHALL own the Sparkle plan role. Its permissions SHALL permit refresh of required resources, reads of the exact Sparkle production state object and prefix-limited listing, and lock operations on the corresponding lock object. Service discovery and refresh SHALL use AWS-managed ReadOnlyAccess. Explicit policy safeguards SHALL constrain state access and sensitive value reads. Cognito writes, unrestricted secret reads, application state writes, and reads of other state objects SHALL be denied.

#### Scenario: Approved role refreshes production

- **WHEN** the approved workflow runs a live plan with the current production configuration
- **THEN** Terraform can refresh the required resources and acquire and release the Sparkle state lock

#### Scenario: Access falls outside the policy

- **WHEN** the plan role requests another application's state, an unrelated secret value, a Cognito write, or a production state write
- **THEN** AWS denies the request

### Requirement: Plan failures are observable

The workflow SHALL report Terraform plan failures as job failures and retain reviewable, sanitized diagnostics for authorized operators. The workflow SHALL avoid persisting raw state or saved Terraform plans in workflow outputs.

#### Scenario: Terraform exits unsuccessfully

- **WHEN** Terraform returns an error
- **THEN** the workflow reports failure and publishes reviewable diagnostics through the approved output channel


### Requirement: Protected deployments can provision new AWS services

The shared infrastructure stack SHALL own Sparkle’s existing deployment role and
grant AWS-managed AdministratorAccess. The role SHALL accept only Sparkle’s
exact GitHub OIDC identity for protected main. The handoff SHALL preserve the
deployment role ARN used by GitHub Actions and DSQL authorization.

#### Scenario: An approved main deployment adds a new AWS service

- **WHEN** the protected main deployment provisions a service outside the old IAM allowlist
- **THEN** the deployment role has the account permissions needed to provision it without a Sparkle-specific IAM policy change

#### Scenario: A pull request requests the deploy role

- **WHEN** an OIDC request comes from a pull request or another repository
- **THEN** AWS denies assumption of the deployment role
