# Code quality remediation briefs

The review covered Sparkle RSS at `e808ab3`. These documents are planning inputs. When ready to take on a change, pass its brief to `openspec-propose` and verify the cited code against the current branch.

| Order | Brief |
| --- | --- |
| 1 | [Restrict Terraform plan access](01-restrict-terraform-plan-access.md) |
| 2 | [x] [Require integration tests before deployment](02-require-deployment-integration-tests.md) |
| 3 | [Harden outbound feed and image requests](03-harden-outbound-feed-requests.md) |
| 4 | [Restore Google Reader compatibility](04-restore-greader-compatibility.md) |
| 5 | [Fix ingestion retries and unsubscribe consistency](05-fix-ingest-retries-and-unsubscribe.md) |
| 6 | [Verify DSQL migrations and scope runtime access](06-verify-dsql-migrations-and-scope-runtime-access.md) |
| 7 | [Fix concurrent web writes and remove dead code](07-fix-concurrent-web-writes-and-remove-dead-code.md) |

Start with the Terraform plan role and deployment gate. Follow with outbound requests and Google Reader compatibility. The ingest, DSQL, and web work can be planned independently, subject to the sequencing in each brief.

For each implementation, run the relevant regression tests and the repository's lint, typecheck, database-backed tests, and build checks. Update the affected design docs and roadmap as changes land. The briefs call out where live DSQL or manual NetNewsWire verification is needed.
