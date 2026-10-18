---
id: BOS-IMPL-GITHUB-001
title: TOVARYN GitHub Delivery and Pull Request Workflow
version: 0.1.0
status: Draft
owner: Engineering Lead
category: Implementation
parent: TOVARYN Full Platform Build Program
last_updated: 2026-09-29
---

# GitHub delivery and pull request workflow

This document makes the [Git and Branching Strategy](../05-Engineering/10-Git_and_Branching_Strategy.md) operational for an IDE coding agent. It applies from Stage 0 through W15. Every **tracked feature, bug fix, security remediation, migration, contract change and material documentation decision** is delivered on a short-lived branch through a pull request (PR). A local build command is a check within a PR, not a reason to create a new PR. A fix to an **open PR** is another commit on that branch; a fix discovered **after merge** gets a new issue and PR linked to the original.

## Set up once on GitHub

1. Create a private repository, push the verified TOVARYN baseline as the initial commit, and set `main` as the default branch. Do not publish `.env`, keys, real data or unredacted probe output.
2. Configure a `main` ruleset/branch protection that requires a PR, passing `check / code` status, and approving human review before merge. Disable force pushes and deletion; require conversation resolution where available. Add code owners for security, financial adapters, schema/migrations and deployment once real reviewers are known. Repository settings, not this Markdown file, enforce these rules.
3. Create GitHub milestones for Stage 0–4 and later W3–W15 waves. Create one issue per B-ticket or bounded module slice. Use labels such as `type:feature`, `type:bug`, `type:security`, `area:api`, `area:integration`, `area:data`, `area:web`, `blocked`, `needs-policy` and `risk:high`; maintain one source of truth for status in Issues/Projects.
4. Assign a human reviewer and owner for each sensitive boundary. A solo founder can draft and test PRs, but should arrange an independent reviewer for authorization, financial side effects, data migration and production security before merge/deployment. Do not forge approval with an AI account.

GitHub supports required PR reviews and status checks through repository rulesets/branch protection, and repository PR/issue templates appear when placed under `.github` on the default branch. See [GitHub rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets) and [templates](https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/about-issue-and-pull-request-templates).

## Work cycle for every ticket or fix

| Step | Required action | GitHub evidence |
|---|---|---|
| 1. Track | Create/select an issue with B-ID or module/wave slice, PRD IDs, acceptance tests, risk class and blockers. Link the decision/contract pack. | Issue number, milestone and assignee |
| 2. Branch | Start from current `main`; use `feature/B04-onboarding-contract`, `fix/B15-unknown-outcome`, `security/B08-tenant-scope` or `docs/W4-document-storage-decision`. | Branch linked to issue |
| 3. Design | For R0, submit a design PR with contract pack/ADR/OpenAPI/data/security changes. Review and merge it before dependent high-risk code. For a small low-risk slice, design and code may share one PR if all R0 evidence is reviewed before merge. | Reviewed contract diff and decisions |
| 4. Implement | Keep one PR to a coherent bounded slice. Add code, migrations, tests, metrics, runbook and docs together. Open a **draft PR early** for visibility; push fixes to the same PR while it is open. | Draft PR linked to issue, commit history |
| 5. Verify | Run relevant local checks and CI. Fill the PR template with commands/results, positive and negative tests, security/financial effects, migration/recovery and gate status. No invented CI/deployment evidence. | CI statuses and redacted test artifacts |
| 6. Review | Request appropriate human review. Resolve comments with commits; re-run checks. Do not self-approve. Resolve or explicitly defer findings with owner and reason. | Reviews, discussion and updated checks |
| 7. Merge | Merge only after required reviews/checks and R1/R2 evidence. Update issue status, link merged PR and any release note. Do not auto-deploy a real bank system on merge. | Merge commit, closed issue, release trace |
| 8. Stage gate | Create a stage/wave gate issue or release PR listing the merged PRs and evidence for G0–G4/R0–R5. Human owner records pass/fail and blockers before next stage. | Gate issue/PR and decision record |

A single stage can contain many PRs. A single PR should not implement an entire stage if review becomes unwieldy. Prefer one ticket or one tightly coupled vertical slice. A failed check or reviewer finding is fixed in the open PR; new post-merge defects get new PRs. Emergency fixes still require an issue, traceable review, focused CI and a post-change review if the approved incident process permits expedited merge.

## Agent instruction and limits

When GitHub access and repository identity are available, the coding agent should create or update the linked issue, branch and **draft PR** for its bounded task, then keep that PR updated with test and review evidence. It must never merge itself or mark a security/financial gate approved. If GitHub access is unavailable, it should finish the local branch/diff and provide the exact issue title/body, PR title/body, test results and commands needed to publish; it must say `PR not created` rather than invent a URL. Do not upload secrets or unredacted bank data in issue/PR descriptions or CI logs.

### Add to each stage prompt

> For each B-ticket or bounded fix, link a GitHub issue and use a short-lived branch. Open a draft PR when the change is reviewable; update it with the contract, code, tests, evidence and risk. Keep review fixes in that PR. After CI and human review, report the PR URL and merge status. Create a separate stage-gate issue/PR listing merged work and evidence. If you cannot access GitHub, prepare the exact issue and PR text and report that they have **not** been created. Never self-approve, auto-merge or deploy to a real institution.

## PR acceptance checklist

- [ ] Linked issue, stage/wave, PRD IDs and bounded scope
- [ ] R0 pack/ADR/API/event/data decisions reviewed where applicable
- [ ] Code, migrations, tests, UX, telemetry and runbook updated together
- [ ] CI: install, lint, typecheck, tests, build and applicable contract/security scans
- [ ] Positive, denial, duplicate, concurrency, timeout/unknown tests where relevant
- [ ] No credentials, real data or sensitive logs in diff or artifacts
- [ ] Migration/rollback or forward-fix and external-effect recovery described
- [ ] Reviewer and gate owner identified; comments resolved
- [ ] Gate status based on actual evidence, with blockers recorded

The [PR template](../../.github/pull_request_template.md) and [issue templates](../../.github/ISSUE_TEMPLATE/) are ready to use after the files reach the default branch. GitHub repository settings still need to be configured by the repository owner.
