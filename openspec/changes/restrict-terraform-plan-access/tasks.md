# Tasks

## 1. Close Existing PR Access

- [x] 1.1 Verify the current AWS account, role ARN, inline policy name and Terraform ownership, deployed state key, and Sparkle OIDC subject format without printing state contents or credentials. Record the confirmed identifiers for the handoff. AWS account `390847857761` owns `sparkle-rss-github-plan` and inline policy `terraform-6f14ce03caa1a1a8ace2cbb9da`. Both are tracked under `module.github_oidc` in `s3://drewmey--devops-tf-state/sparkle-rss/prod/terraform.tfstate`. A successful deploy role session recorded the immutable OIDC repository identity `rewdy@412050/sparkle-rss@1343344919`.
- [x] 1.2 Remove the automatic live PR plan and close the old trust through the ordinary Sparkle deploy path. Verify same-repository and fork PR checks build and validate offline, the old workflow context cannot assume the role, and outstanding sessions have been addressed. Document the temporary live-plan outage in the infrastructure guide.

## 2. Adopt the Scoped Role

- [x] 2.1 Prepare central adoption of both roles. Verify Terraform renders ReadOnlyAccess plus the plan state and secret safeguards and AdministratorAccess for the deploy role. Confirm existing GitHub and GitLab entries are unaffected.
- [ ] 2.2 Release the deploy role and its inline policy from Sparkle without destroying them. The plan role and policy were already released with trust closed in PR #9. Verify both original role ARNs, Sparkle and DSQL references, and an in-place handoff plan. After Sparkle releases ownership, adopt the roles in the central stack and verify that the legacy deploy policy is removed only after AdministratorAccess is attached.

## 3. Enable Approved Plans

- [ ] 3.1 Add the trusted dispatch workflow, exact-SHA approval and checkout, protected environment, and authorized diagnostics. Bind required build inputs to the approved SHA. Review the workflow permissions and run rejection checks for invalid revisions and unauthorized refs before enabling role trust. Document dispatch, approval, output access, and rollback in Sparkle's infrastructure guide. PR #10 shipped the workflow. Runs 46079717381 and 46079719660 exercised rejection, and run 46079753952 is waiting for approval of the original candidate after its branch advanced. The diagnostics recipient still needs configuration.
- [ ] 3.2 Enable the exact environment trust from the shared infrastructure stack after verifying the reviewer gate and diagnostics controls. Test an approved refresh and lock lifecycle, and verify effective policy denials for unrelated state and secrets, state object writes, and Cognito writes using policy evaluation. Record any narrowly scoped provider permissions learned from refresh.
- [ ] 3.3 Verify the job plans the approved SHA after a branch advance, a deliberately failing plan fails the job while retaining authorized diagnostics, and ordinary verification still runs without AWS. Check for raw plans, state, or sensitive output in accessible logs, summaries and artifacts, then update the remediation status, roadmap, and decision log with the verified results.
