---
id: BOS-DB-CLASS-001
title: Data Classification
version: 1.0.0
status: Draft
owner: Data Governance & Security
category: Database
parent: TOVARYN Database Documentation
last_updated: 2026-09-25
---

# TOVARYN Data Classification

## 1. Purpose

This document defines how TOVARYN classifies data according to:

- Sensitivity
- Business impact
- Disclosure risk
- Integrity requirements
- Access requirements
- Operational criticality

Classification determines how data shall be:

- Stored
- Transmitted
- Logged
- Accessed
- Exported
- Retained
- Backed up
- Shared
- Deleted

This framework does not replace jurisdiction-specific privacy, banking, or regulatory classification requirements.

---

# 2. Core Principle

> Data protection controls shall be based on the sensitivity and business impact of the data, not merely on the system in which the data happens to reside.

---

# 3. Classification Objectives

The TOVARYN classification framework shall help answer:

```text
Who may access this data?

Can it appear in logs?

Can it leave the tenant boundary?

Does it require encryption?

May it be used in AI systems?

May it be copied to development?

How long may it be retained?
```

---

# 4. Baseline Classification Levels

TOVARYN defines four baseline classes:

```text
PUBLIC
INTERNAL
CONFIDENTIAL
RESTRICTED
```

A deployment may introduce additional labels, but shall map them to these platform concepts where possible.

---

# 5. PUBLIC

PUBLIC data is intentionally approved for unrestricted external disclosure.

Examples may include:

- Public product descriptions
- published API documentation
- public service status
- marketing content

Public classification must be intentional.

Data is not public merely because it appears on an externally accessible system.

---

# 6. PUBLIC Controls

PUBLIC data:

- May be exposed externally through approved channels.
- Still requires integrity protection.
- Shall not contain hidden credentials or sensitive metadata.
- Shall still follow approved publishing processes.

---

# 7. INTERNAL

INTERNAL data is intended for normal organizational use but is not approved for public disclosure.

Examples may include:

- Internal technical documentation
- non-sensitive operational dashboards
- internal service metadata
- non-sensitive configuration descriptions

---

# 8. INTERNAL Controls

INTERNAL data should:

- Require authenticated organizational access where applicable.
- Not be published externally without review.
- Be excluded from public logs or documentation unless intentionally reclassified.

---

# 9. CONFIDENTIAL

CONFIDENTIAL data could cause meaningful customer, partner, employee, commercial, or operational harm if improperly disclosed.

Examples may include:

- Customer contact information
- Partner commercial configuration
- case details
- transaction metadata
- internal risk information
- customer documents
- employee information

---

# 10. CONFIDENTIAL Controls

CONFIDENTIAL data shall normally require:

- Authentication
- authorization
- encryption in transit
- encryption at rest where supported by platform architecture
- controlled logging
- controlled export
- retention governance

---

# 11. RESTRICTED

RESTRICTED is the highest baseline TOVARYN classification.

It covers information requiring exceptionally strong controls because unauthorized disclosure, modification, or misuse could create serious:

- Financial
- security
- privacy
- legal
- operational

impact.

---

# 12. RESTRICTED Examples

Potential examples include:

- Passwords
- authentication secrets
- private keys
- API client secrets
- card security data
- PIN-related secrets
- security recovery material
- highly sensitive identity evidence
- certain regulated financial or personal data

Exact classification depends on context and applicable policy.

---

# 13. Secrets

Secrets are RESTRICTED by default.

Examples:

```text
password
private_key
client_secret
API credential
signing secret
encryption key
```

---

# 14. Secret Storage

RESTRICTED secrets shall not normally be stored in ordinary business database columns.

Use approved:

- Secret manager
- KMS
- HSM

or equivalent protected key-management infrastructure where appropriate.

---

# 15. Card Data

Card-related data requires special handling.

TOVARYN shall minimize storage of card data.

Sensitive authentication data such as CVV shall not be stored where prohibited by applicable card-industry requirements.

TOVARYN design should minimize PCI scope through:

- Tokenization
- masking
- provider-hosted capabilities
- restricted access

where applicable.

---

# 16. Personal Data

Personal information may fall into CONFIDENTIAL or RESTRICTED classification depending on:

- Sensitivity
- aggregation
- context
- jurisdiction

Examples:

- Full legal name
- phone
- email
- residential address
- identity numbers
- identity documents

---

# 17. Identity Numbers

Government or financial identity numbers should normally receive strong protection.

Examples may include jurisdiction-specific identifiers such as:

- BVN
- NIN
- national identification numbers
- tax identifiers

where used by a particular deployment.

These identifiers shall not be treated as universally required TOVARYN data fields.

---

# 18. Authentication Data

Authentication material shall be separated from ordinary identity/profile data.

Example:

```text
Staff profile
→ CONFIDENTIAL

Password hash / private authentication material
→ RESTRICTED
```

---

# 19. Financial Data

Financial data classification depends on detail and exposure.

Examples:

```text
Public product interest rate
→ PUBLIC

Customer account reference
→ CONFIDENTIAL

Customer balance
→ CONFIDENTIAL / RESTRICTED depending policy

Cryptographic payment secret
→ RESTRICTED
```

---

# 20. Transaction Data

Transaction records may contain:

- Customer identifiers
- account references
- amounts
- beneficiaries
- descriptions
- external references

They shall generally be treated as sensitive customer/business information.

---

# 21. Documents

Document classification shall consider both:

- Document metadata
- Document content

A generic filename may be INTERNAL while the underlying KYC document is RESTRICTED.

---

# 22. Case Data

Case or complaint records may contain:

- Customer information
- internal investigation information
- financial details
- employee comments

Default classification should therefore be at least CONFIDENTIAL unless a more specific policy applies.

---

# 23. Risk and Fraud Data

Risk/fraud alerts and investigative information should normally be CONFIDENTIAL or RESTRICTED.

Access shall be limited to authorized functions.

---

# 24. Audit Data

Audit data may contain:

- User identity
- resource references
- configuration changes
- IP addresses
- sensitive administrative activity

Audit records are not automatically low-sensitivity merely because they are metadata.

---

# 25. Logs

Log classification depends on content.

Logs shall be designed to avoid unnecessary inclusion of CONFIDENTIAL or RESTRICTED values.

---

# 26. Telemetry Metadata

Operational fields such as:

```text
service_name
environment
duration_ms
error_code
```

may often be INTERNAL.

Combining them with customer/account identifiers may increase classification.

---

# 27. Search Data

Search indexes inherit the classification of the source information they index.

Search technology does not reduce data sensitivity.

---

# 28. Analytical Data

Analytics data shall retain classification derived from the underlying records unless properly:

- Aggregated
- anonymized

according to approved governance rules.

---

# 29. AI Data

AI-related data shall be classified based on content.

Examples:

```text
Public product FAQ
→ PUBLIC

Internal architecture documentation
→ INTERNAL

Customer complaint text
→ CONFIDENTIAL

Authentication secrets
→ RESTRICTED and generally excluded
```

---

# 30. AI Prompt Construction

Prompt-building logic shall prevent unnecessary inclusion of sensitive data.

The model only receives data required for the approved use case.

---

# 31. AI Provider Boundary

External AI providers shall only receive classifications explicitly approved for that deployment and processing arrangement.

---

# 32. Derived Data

Derived information may remain sensitive even if the source data is transformed.

Example:

```text
Fraud Risk Score
```

may reveal sensitive information despite not reproducing raw transactions.

---

# 33. Aggregation Risk

A dataset containing many individually low-risk fields may become more sensitive when combined.

Classification shall account for aggregation.

---

# 34. Data Labeling

Material schemas should document classification at appropriate levels:

- Database
- table
- column
- object/document type

depending on the data.

---

# 35. Column Classification Metadata

Schema documentation may identify:

```text
column_name
classification
data_owner
masking_required
logging_allowed
```

---

# 36. Default Classification

When sensitivity is uncertain, data shall receive the more protective reasonable classification until reviewed.

---

# 37. Classification Ownership

Classification shall be jointly informed by:

- Data owner
- Security
- Privacy/compliance
- Engineering

where appropriate.

---

# 38. Access Control

Classification does not itself grant access.

Access shall still be based on:

- Role
- permission
- tenant
- business purpose
- resource ownership

---

# 39. Need-to-Know

CONFIDENTIAL and RESTRICTED information should follow need-to-know principles.

---

# 40. Field-Level Protection

Selected fields may require stronger controls than the rest of their table.

Possible controls:

- Application-layer encryption
- tokenization
- masking
- separate secret store
- field-level access restrictions

---

# 41. Encryption in Transit

CONFIDENTIAL and RESTRICTED information shall use protected transport.

Production plaintext transmission over untrusted networks is prohibited.

---

# 42. Encryption at Rest

CONFIDENTIAL and RESTRICTED production data should use encryption at rest through approved database/storage capabilities.

Additional field-level encryption may be required for selected data.

---

# 43. Key Management

Encryption keys shall be governed independently from the data they protect.

---

# 44. Logging Policy

General guidance:

| Classification | Logging |
|---|---|
| PUBLIC | Allowed where useful |
| INTERNAL | Allowed with normal controls |
| CONFIDENTIAL | Minimize / mask |
| RESTRICTED | Generally prohibit raw values |

---

# 45. Masking

Masked representations may be used for support.

Example:

```text
Account Number:
******6789
```

Exact masking rules depend on data type.

---

# 46. Development Environments

CONFIDENTIAL and RESTRICTED production data shall not be copied into development casually.

Use:

- Synthetic data
- anonymized data
- approved masking

---

# 47. Test Fixtures

Test fixtures shall not contain real:

- Customer credentials
- production secrets
- sensitive customer documents

---

# 48. Data Export

Exports containing CONFIDENTIAL or RESTRICTED data shall require:

- Authorization
- audit
- secure delivery
- retention/expiry where appropriate

---

# 49. Download Controls

Sensitive document/report downloads may require:

- Short-lived links
- authentication
- authorization
- access logging

---

# 50. Email / Messaging

RESTRICTED information should not be transmitted through ordinary email/SMS unless explicitly approved and protected for that use case.

---

# 51. Clipboard / UI Exposure

Interfaces should minimize unnecessary exposure of sensitive values.

Potential controls:

- Masking
- reveal-on-demand
- permission checks
- timeout

---

# 52. Search Results

Search results shall not display sensitive fields solely because the user may search for the resource.

Field-level authorization still applies.

---

# 53. Database Administrator Access

Database-level privileged access can bypass application controls.

Such access shall therefore be tightly restricted and audited.

---

# 54. Backup Classification

Backups inherit the highest material classification of the data they contain.

---

# 55. Archive Classification

Archiving data does not lower its classification.

---

# 56. Retention

Classification and retention are related but distinct.

Highly sensitive data should not be retained longer than its approved purpose requires.

---

# 57. Deletion

Deletion workflows shall account for classified copies across:

- Operational databases
- search
- object storage
- analytics
- archive

where policy requires deletion.

---

# 58. Incident Response

Data classification shall help determine incident severity.

Unauthorized exposure of RESTRICTED data generally requires stronger response than exposure of PUBLIC information.

Exact incident classification belongs to Security Operations policy.

---

# 59. Data Loss Prevention

DLP controls may be applied to:

- Exports
- storage
- email
- document repositories
- endpoints

where institution capability requires them.

---

# 60. API Classification

API specifications should identify highly sensitive response fields where this improves governance and SDK/UI behavior.

---

# 61. Event Classification

Event schemas shall be reviewed for unnecessary sensitive content.

Do not publish a complete customer record when only:

```text
customer_id
status
```

is required.

---

# 62. Webhook Classification

Partner webhook payloads shall be data-minimized according to the partner's entitlement.

---

# 63. Classification Review

Classification shall be reviewed when:

- New data is introduced
- business usage changes
- integration changes
- regulation/policy changes
- data becomes externally exposed

---

# 64. Data Inventory

The Enterprise Data Platform / governance capability should eventually maintain an inventory containing:

```text
Data Asset
Owner
Classification
Location
Retention
Source
Consumers
```

---

# 65. Acceptance Criteria

The Data Classification framework is acceptable when:

1. PUBLIC, INTERNAL, CONFIDENTIAL, and RESTRICTED are defined.
2. Secrets receive the strongest baseline protection.
3. Classification applies to operational, analytical, search, AI, audit, and backup data.
4. Sensitive data is minimized in logs and events.
5. Development environments do not receive uncontrolled production data.
6. Export/download controls are classification-aware.
7. Encryption and masking requirements derive from classification.
8. Data ownership and classification can be documented together.
9. Classification does not replace authorization.
10. Jurisdiction-specific requirements can extend the framework without redefining TOVARYN core architecture.
