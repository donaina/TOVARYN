---
id: BOS-ENG-GIT-001
title: Git and Branching Strategy
version: 1.0.0
status: Draft
owner: Engineering
category: Engineering
parent: TOVARYN Engineering Principles
last_updated: 2026-09-24
---

# TOVARYN Git and Branching Strategy

## 1. Purpose

This document defines how TOVARYN source code, infrastructure code, schemas, and documentation are version-controlled.

The goal is to support:

- Safe collaboration
- Clear change history
- Reviewable changes
- Controlled releases
- Traceability
- Fast recovery
- Automated delivery

---

# 2. Core Principles

## GIT-PRN-001 — Main Is Deployable

The default branch should remain in a releasable state.

## GIT-PRN-002 — Changes Are Reviewed

Production code shall not normally be pushed directly to the protected default branch.

## GIT-PRN-003 — Short-Lived Branches

Feature branches should remain short-lived to reduce divergence and merge risk.

## GIT-PRN-004 — History Is Evidence

Commits and pull requests shall provide enough context to understand why a change occurred.

---

# 3. Default Branch

Recommended default branch:

```text id="git1"
main
```

`main` shall represent the latest approved integrated state.

---

# 4. Protected Branch

The default branch shall be protected.

Recommended protections include:

- Pull request required
- Required reviews
- Required CI checks
- No force push
- No direct deletion
- Restricted administrators where applicable

---

# 5. Branching Model

TOVARYN should use a trunk-oriented model with short-lived branches.

Typical flow:

```text id="git2"
main
  ↓
feature/BANKOS-123-add-case-escalation
  ↓
Pull Request
  ↓
CI / Review
  ↓
main
```

---

# 6. Feature Branches

Recommended format:

```text id="git3"
feature/<ticket-or-requirement>-<short-description>
```

Example:

```text id="git4"
feature/BANKOS-CRM-120-customer-search
```

---

# 7. Bugfix Branches

Recommended:

```text id="git5"
fix/BANKOS-431-webhook-retry
```

---

# 8. Hotfix Branches

For urgent production corrections:

```text id="git6"
hotfix/BANKOS-521-transfer-timeout
```

Hotfixes still require:

- Review
- tests
- production traceability

Emergency policy may shorten approval without removing accountability.

---

# 9. Chore Branches

Examples:

```text id="git7"
chore/update-dependencies
chore/improve-ci-cache
```

---

# 10. Documentation Branches

Documentation-only changes may use:

```text id="git8"
docs/update-integration-architecture
```

---

# 11. Long-Lived Release Branches

Long-lived release branches should not be the default workflow.

They may be used where TOVARYN maintains multiple supported production versions.

Example:

```text id="git9"
release/1.4
```

---

# 12. Branch Lifetime

Feature branches should be merged or closed quickly.

If work requires weeks of development, consider:

- Smaller incremental changes
- Feature flags
- Vertical slices

rather than maintaining a highly divergent branch.

---

# 13. Branch Synchronization

Branches shall regularly synchronize with the default branch when necessary.

Prefer rebasing before merge where team policy requires clean history, but do not rewrite shared branch history without coordination.

---

# 14. Force Push

Force push shall be disabled on protected branches.

On personal feature branches, force push may be permitted where team policy allows.

---

# 15. Commit Scope

Commits should contain one coherent change.

Avoid commits combining:

- Feature
- unrelated refactor
- dependency upgrade
- formatting of entire repository

without necessity.

---

# 16. Commit Messages

Recommended format:

```text id="git10"
<type>(<scope>): <summary>
```

Example:

```text id="git11"
feat(workflow): prevent maker self-approval
```

---

# 17. Commit Types

Suggested types:

- `feat`
- `fix`
- `refactor`
- `test`
- `docs`
- `chore`
- `build`
- `ci`
- `perf`
- `security`

---

# 18. Requirement Reference

Material feature/fix commits or PRs should reference:

- Requirement ID
- Issue/ticket
- Incident

where available.

---

# 19. Commit Message Quality

Good:

```text id="git12"
fix(eih): prevent retry after ambiguous transfer timeout
```

Weak:

```text id="git13"
fix stuff
```

---

# 20. Generated Files

Generated artifacts should not be committed unless:

- Required by runtime/build
- required for external consumers
- intentionally versioned

Generated noise shall be minimized.

---

# 21. Secrets

Secrets shall never be committed.

If a secret is accidentally committed:

1. Treat it as compromised.
2. Revoke or rotate it.
3. Remove it from active source.
4. Clean history if policy requires.
5. Investigate exposure.

Simply deleting it in a later commit is insufficient.

---

# 22. Binary Files

Large binaries should not normally be stored directly in Git.

Use appropriate:

- Artifact repository
- object storage
- package registry

unless the binary is intentionally repository-managed.

---

# 23. Vendor Code

Vendored third-party code shall only be committed where there is a clear operational reason.

---

# 24. Pull Requests

Every non-trivial change shall use a pull request.

A PR should contain:

- Purpose
- related requirement/ticket
- summary
- testing
- migration impact
- operational impact
- screenshots where UI changes apply

---

# 25. Pull Request Size

PRs should remain reviewable.

Large changes should be split where this improves:

- Understanding
- testability
- rollback

without artificially fragmenting one atomic change.

---

# 26. Draft Pull Requests

Draft PRs may be used for early collaboration.

Draft status shall not bypass CI or review requirements before merge.

---

# 27. Merge Strategy

The repository shall choose a consistent strategy such as:

- Squash merge
- merge commit
- rebase merge

Squash merge is suitable for many TOVARYN feature repositories because it keeps `main` history focused on completed changes.

Final policy may vary by repository.

---

# 28. Squash Commit Message

When squash merging, the final message should describe the completed change and preserve ticket/requirement references.

---

# 29. Merge Requirements

Before merging to `main`:

- CI passes
- required reviews complete
- unresolved critical comments addressed
- conflicts resolved
- required security checks pass

---

# 30. CODEOWNERS

Critical repository areas should use CODEOWNERS or equivalent ownership controls.

Examples:

```text id="git14"
/auth/            @identity-team
/integrations/    @integration-team
/migrations/      @service-owner @database-reviewers
/security/        @security-team
```

Exact ownership is repository-specific.

---

# 31. Sensitive Areas

Additional review may be required for:

- Authentication
- Authorization
- Payment execution
- Database migrations
- Multi-tenancy
- cryptography
- infrastructure
- security policy

---

# 32. Tags

Production releases shall use immutable Git tags.

Recommended:

```text id="git15"
v1.4.2
```

---

# 33. Semantic Versioning

Services may use semantic versioning where appropriate:

```text id="git16"
MAJOR.MINOR.PATCH
```

Major:
Breaking compatibility.

Minor:
Backward-compatible feature.

Patch:
Backward-compatible fix.

---

# 34. Pre-Release Versions

Examples:

```text id="git17"
v2.0.0-alpha.1
v2.0.0-beta.2
v2.0.0-rc.1
```

---

# 35. Release Tags

Release tags shall point to the exact source revision used to produce production artifacts.

---

# 36. Repository Structure

Each service repository should include applicable:

```text id="git18"
README.md
CHANGELOG.md
CODEOWNERS
CONTRIBUTING.md
src/
tests/
docs/
migrations/
```

---

# 37. Monorepo vs Polyrepo

TOVARYN does not mandate one repository model globally.

An ADR may define repository strategy.

Regardless of model:

- Ownership remains explicit.
- builds remain reproducible.
- service boundaries remain visible.

---

# 38. Monorepo Rules

If using a monorepo:

- Changes should trigger only relevant pipelines where practical.
- dependency boundaries should be enforceable.
- CODEOWNERS should identify domain ownership.

---

# 39. Polyrepo Rules

If using multiple repositories:

- Contract versions shall remain coordinated.
- shared libraries require controlled versioning.
- dependency discovery shall remain documented.

---

# 40. Git Hooks

Local Git hooks may run:

- Formatting
- linting
- lightweight tests
- secret detection

Hooks complement but do not replace server-side CI.

---

# 41. History Rewriting

Shared protected history shall not be rewritten.

---

# 42. Reverts

Production regressions should normally be reverted using a new commit rather than altering published history.

---

# 43. Hotfix Traceability

A hotfix shall identify:

- Incident or defect
- production version affected
- fix
- verification
- target release

---

# 44. Cherry-Picks

Cherry-picks across supported release branches shall remain traceable to the original change.

---

# 45. Release Notes

Material merged changes should carry metadata sufficient to generate or support release notes.

---

# 46. Deprecated Branches

Merged or abandoned short-lived branches should be deleted to keep repository state clean.

---

# 47. Repository Permissions

Git repository permissions shall follow least privilege.

Examples:

- Read
- write
- maintain
- administrator

Production engineers do not automatically require repository administration.

---

# 48. Auditability

Protected branch changes shall retain:

- Actor
- review
- CI status
- merge time
- source commit

---

# 49. Git Acceptance Criteria

This strategy is adopted when:

1. `main` is protected.
2. Changes normally flow through PRs.
3. CI is required before merge.
4. Secret scanning exists.
5. Branches are short-lived.
6. Critical paths have ownership rules.
7. Releases are tagged.
8. Production artifacts map to commits.
9. Shared history is not rewritten.
10. Hotfixes remain reviewed and traceable.

## Operational PR workflow

The [GitHub Delivery Workflow](../09-Implementation/21-GitHub_Delivery_Workflow.md) defines issue/PR granularity, draft review, fixes, evidence and stage tracking for the full build.
