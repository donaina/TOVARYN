---
id: BOS-ENG-DEP-001
title: Dependency Management Standards
version: 1.0.0
status: Draft
owner: Engineering & Security
category: Engineering
parent: TOVARYN Engineering Principles
last_updated: 2026-09-24
---

# TOVARYN Dependency Management Standards

## 1. Purpose

This document defines how TOVARYN manages third-party libraries, packages, SDKs, runtimes, frameworks, containers, and external software dependencies.

The objective is to reduce:

- Supply-chain risk
- Abandoned packages
- Incompatible upgrades
- Hidden transitive risk
- Build unreliability
- Security exposure
- Unnecessary dependency sprawl

---

# 2. Dependency Principles

## DEP-PRN-001 — Every Dependency Has Cost

Adding a dependency introduces:

- Security surface
- Upgrade work
- licensing implications
- transitive dependencies
- compatibility risk

Dependencies shall be intentional.

---

## DEP-PRN-002 — Prefer Mature Dependencies

For commodity functionality, prefer well-maintained, widely used, actively supported libraries.

---

## DEP-PRN-003 — Minimize Unnecessary Dependencies

Do not add a package for trivial functionality that can be safely implemented and maintained internally.

---

## DEP-PRN-004 — Pin Production Dependencies

Production builds shall use controlled versions.

---

## DEP-PRN-005 — Monitor Continuously

Dependencies shall be scanned and reviewed throughout their lifecycle.

---

# 3. Dependency Categories

TOVARYN dependency management applies to:

- Application libraries
- Frameworks
- Runtime versions
- Database drivers
- SDKs
- CLI tools
- Build tools
- Infrastructure modules
- Container base images
- Frontend packages
- AI SDKs
- Test libraries

---

# 4. Dependency Approval

Routine low-risk dependencies may follow standard engineering review.

Higher-risk dependencies should receive additional review when they:

- Handle authentication
- handle cryptography
- parse untrusted files
- execute code
- provide database connectivity
- operate at network edge
- are poorly maintained
- introduce large transitive trees

---

# 5. Evaluation Criteria

Before adopting a significant dependency, consider:

- Maintenance activity
- release cadence
- security history
- ecosystem maturity
- documentation
- compatibility
- licensing
- size
- transitive dependencies
- alternatives

---

# 6. Dependency Ownership

Every repository team owns the dependencies it introduces.

Security or platform teams may provide governance but do not replace service ownership.

---

# 7. Version Pinning

Production dependencies shall use exact or lockfile-resolved versions where the package ecosystem supports it.

---

# 8. Lockfiles

Repositories shall commit applicable lockfiles.

Examples may include:

- `package-lock.json`
- `pnpm-lock.yaml`
- `yarn.lock`
- `poetry.lock`
- equivalent ecosystem lockfile

---

# 9. Lockfile Integrity

CI shall use lockfiles during builds.

Unexpected lockfile changes shall be reviewed.

---

# 10. Floating Versions

Avoid uncontrolled versions such as:

```text id="depm1"
latest
*
>=0
```

for production-critical dependencies.

---

# 11. Runtime Version

Runtime versions shall be controlled.

Examples:

- Node.js
- Java
- Python
- Go

Repository tooling should make the expected runtime explicit.

---

# 12. Framework Version

Major frameworks shall have defined supported versions.

Upgrade plans shall account for security-support timelines.

---

# 13. Dependency Updates

Updates should occur routinely rather than only during emergencies.

A healthy repository should avoid years of accumulated upgrade debt.

---

# 14. Automated Update Tools

Automated dependency-update tooling may create pull requests.

Automated upgrades shall still pass:

- CI
- security scans
- compatibility tests
- human review where appropriate

---

# 15. Major Upgrades

Major-version upgrades shall be treated as potentially breaking.

Review should include:

- Release notes
- migration guidance
- API changes
- performance impact
- security changes

---

# 16. Security Advisories

Known vulnerabilities shall be triaged according to:

- Severity
- exploitability
- exposure
- business criticality
- compensating controls

---

# 17. Vulnerability Severity

External severity ratings shall not be the sole determinant of operational priority.

Context matters.

---

# 18. Critical Vulnerabilities

Critical exploitable vulnerabilities in production-facing dependencies should receive urgent review and remediation.

---

# 19. Dependency Exceptions

Where an immediate upgrade is impossible, an exception shall document:

- Vulnerability
- affected component
- exposure
- compensating control
- owner
- target remediation date

---

# 20. Deprecated Dependencies

Deprecated or abandoned dependencies shall have a replacement plan.

---

# 21. Unmaintained Packages

New unmaintained packages shall not be adopted without explicit justification and review.

---

# 22. Transitive Dependencies

Teams remain responsible for risk introduced transitively.

A vulnerability is not irrelevant merely because it came from another package.

---

# 23. Dependency Tree Review

Large or security-sensitive additions should be reviewed for unexpected transitive components.

---

# 24. Licensing

Dependencies shall use licenses acceptable to TOVARYN distribution and commercial strategy.

---

# 25. License Inventory

Production dependency inventories should record licenses where tooling permits.

---

# 26. Prohibited Licensing

Dependencies creating incompatible distribution obligations shall require legal/organizational approval before adoption.

---

# 27. Package Sources

Production dependencies shall come from approved repositories/registries.

---

# 28. Private Packages

Internal packages shall use controlled private registries where appropriate.

---

# 29. Typosquatting Protection

Package names shall be reviewed carefully.

CI/security tooling should detect suspicious or unexpected packages where possible.

---

# 30. Package Integrity

Package managers should verify integrity checksums/signatures where supported.

---

# 31. Dependency Scripts

Install-time scripts can execute code.

Repositories shall understand the risk of packages using:

- `postinstall`
- setup hooks
- build hooks

especially in CI environments.

---

# 32. Container Base Images

Base images shall:

- Come from approved sources
- use explicit tags/digests
- receive vulnerability scans
- avoid unnecessary packages

---

# 33. Minimal Images

Production images should contain only required runtime dependencies.

---

# 34. Base Image Updates

Base images shall be refreshed routinely for security updates.

---

# 35. OS Packages

Operating-system packages inside containers or servers shall be managed and patched.

---

# 36. SDK Wrapping

Vendor SDKs should be wrapped behind TOVARYN-owned interfaces where provider coupling would otherwise spread.

---

# 37. Cloud SDKs

Cloud-provider SDK usage shall not unnecessarily leak provider-specific concepts into core business domains.

---

# 38. AI SDKs

AI provider SDKs shall be isolated behind the TOVARYN AI gateway/provider abstraction where possible.

---

# 39. Database Drivers

Database drivers shall use supported versions compatible with:

- database version
- runtime
- security requirements

---

# 40. Cryptographic Libraries

Security-sensitive cryptographic dependencies require additional review.

Custom or obscure crypto libraries shall not be used casually.

---

# 41. Test Dependencies

Test-only dependencies remain part of the supply chain.

They shall still be scanned and maintained.

---

# 42. Development Dependencies

Development tooling shall not be automatically included in production artifacts.

---

# 43. Unused Dependencies

Unused dependencies shall be removed.

They continue to create risk and build cost even when code no longer uses them.

---

# 44. Duplicate Libraries

Avoid unnecessary multiple libraries performing the same core function.

Examples:

- Multiple HTTP clients
- Multiple date libraries
- Multiple validation frameworks

unless migration or specific use cases justify them.

---

# 45. Internal Shared Libraries

Shared internal libraries should contain genuinely reusable platform concerns.

Avoid building a giant shared library coupling every TOVARYN service.

---

# 46. Shared Library Versioning

Internal libraries shall be versioned.

Breaking changes shall follow controlled migration.

---

# 47. Shared Domain Models

Avoid publishing one universal shared package containing all domain entities.

This creates tight coupling between services.

Share contracts intentionally.

---

# 48. Dependency Removal

Removing a dependency shall verify:

- Code no longer requires it
- build still passes
- runtime still works
- transitive package behavior is understood

---

# 49. Software Bill of Materials

Production releases should support generation of a Software Bill of Materials where tooling and security policy require it.

---

# 50. Dependency Scanning

CI shall run automated dependency vulnerability scanning.

---

# 51. Scan Failure Policy

Critical findings may block merge or production depending on severity and exploitability.

---

# 52. False Positives

Suppressed findings shall document why the result is not applicable.

---

# 53. Dependency Dashboard

Platform/security teams may maintain visibility into:

- Outdated dependencies
- vulnerable packages
- unsupported runtimes
- unowned components

---

# 54. Upgrade Testing

Dependency updates shall run the same relevant automated test suites as ordinary code changes.

---

# 55. Runtime Compatibility

Upgrading runtimes shall test:

- Application startup
- database clients
- network clients
- cryptography
- build pipeline
- performance-sensitive paths

---

# 56. Emergency Patch

When a critical dependency vulnerability requires emergency change:

1. Update dependency.
2. Run targeted verification.
3. Deploy through controlled emergency path.
4. complete full regression as soon as practical.
5. document the response.

---

# 57. Dependency Inventory

Each production service should make its major dependencies discoverable through repository metadata, build metadata, SBOM, or equivalent tooling.

---

# 58. Dependency Acceptance Criteria

Dependency Management Standards are adopted when:

1. Production versions are controlled.
2. Lockfiles are committed where applicable.
3. Dependency scans run automatically.
4. Critical vulnerabilities are triaged.
5. Abandoned dependencies have replacement plans.
6. Licenses are considered.
7. Base images are scanned and versioned.
8. Vendor SDKs are isolated where useful.
9. Unused dependencies are removed.
10. Releases can produce a meaningful dependency inventory.
