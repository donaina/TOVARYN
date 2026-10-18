---
id: BOS-ARCH-AI-001
title: AI Architecture
version: 1.0.0
status: Draft
owner: AI & Platform Architecture
category: Architecture
parent: TOVARYN Logical Architecture
last_updated: 2026-09-21
---

# TOVARYN AI Architecture

## 1. Purpose

This document defines the architecture for governed AI capabilities within TOVARYN.

It covers:

- Model access
- AI gateway
- Retrieval-Augmented Generation
- Enterprise knowledge
- Tool calling
- Model routing
- Prompt management
- Security
- Audit
- Evaluation
- Human review
- Data boundaries

The AI architecture is designed around one central rule:

> AI may assist TOVARYN users and processes, but it shall not bypass authoritative systems, security controls, or accountable human decision-making.

---

# 2. High-Level Architecture

```text id="ai1"
TOVARYN User / Module
        ↓
AI Experience / Assistant
        ↓
AI Gateway
├── Authentication Context
├── Authorization
├── Prompt Policy
├── Model Routing
├── Guardrails
├── Audit
└── Cost / Usage Controls
        │
        ├───────────────┐
        ▼               ▼
Retrieval Layer      Tool Layer
        │               │
        ▼               ▼
Knowledge / Data    Approved TOVARYN APIs
        │
        └──────┬────────┘
               ▼
           AI Model
               ↓
        Output Validation
               ↓
             User
```

---

# 3. AI Gateway

## BANKOS-AIARCH-101 — Central Gateway

Production TOVARYN AI requests should pass through a governed AI gateway or equivalent abstraction.

The gateway shall centralize:

- Provider configuration
- Model routing
- Authentication
- Policy
- Audit
- Cost controls
- Guardrails

---

# 4. Provider Abstraction

TOVARYN shall avoid unnecessarily coupling all AI features directly to one model provider.

Supported providers may include:

- Hosted external models
- Private hosted models
- Institution-hosted models
- Specialized domain models

The architecture shall allow approved provider replacement where practical.

---

# 5. Model Registry

Every production-approved model shall have metadata including:

- Provider
- Model identifier
- Version
- Allowed use cases
- Data restrictions
- Context limit
- Cost category
- Deployment region where relevant
- Status

---

# 6. Model Routing

## BANKOS-AIARCH-110 — Routing Policy

Requests may route according to:

- Use case
- Sensitivity
- Latency
- Capability
- Cost
- Data-residency restrictions

---

## BANKOS-AIARCH-111 — Fallback

Model fallback may be permitted for appropriate low-risk use cases.

Fallback shall not route restricted information to a provider that is not approved to receive it.

---

# 7. Prompt Management

Production system prompts shall be controlled assets.

Prompt records may include:

- Prompt ID
- Use case
- Version
- Owner
- Model requirements
- Guardrails
- Evaluation status

---

# 8. Prompt Versioning

Material prompt changes shall be traceable to:

- Version
- Change
- Evaluation
- Release

---

# 9. User Prompt Handling

User-provided content shall be treated as untrusted input.

The model shall not be allowed to interpret user text as authorization to bypass platform controls.

---

# 10. Retrieval-Augmented Generation

## BANKOS-AIARCH-120 — RAG

Enterprise factual use cases should use governed retrieval where appropriate.

Potential sources:

- Policies
- Procedures
- Documents
- Customer context
- Cases
- Reports
- Product documentation

---

# 11. Retrieval Authorization

Retrieval shall occur using the requesting user's effective authorization context.

Conceptual flow:

```text id="ai2"
User
 ↓
AI Assistant
 ↓
Authorized Search/Retrieval
 ↓
Permitted Sources Only
 ↓
Model Context
```

---

# 12. Retrieval Filtering

Filtering shall account for:

- Tenant
- Role
- Resource scope
- Data classification
- Partner boundary
- Module permission

---

# 13. Vector Stores

Semantic/vector indexes are derived stores.

They shall:

- Preserve source references
- Preserve access boundaries
- Support removal/reindex
- Avoid unnecessary sensitive content

---

# 14. Source Attribution

Where AI answers rely on enterprise knowledge, the experience should expose source references where practical.

---

# 15. Context Construction

AI context should contain the minimum information required for the use case.

Full customer records shall not be included merely because they are available.

---

# 16. Sensitive Data

Sensitive information shall only be sent to an AI model when:

- The use case requires it.
- User access permits it.
- Provider/deployment policy permits it.
- Data-classification rules permit it.

---

# 17. AI Tool Layer

AI may invoke approved tools representing TOVARYN APIs.

Examples:

- Search customer
- Retrieve case
- Summarize workflow
- Retrieve report
- Create draft service request

---

# 18. Tool Authorization

## BANKOS-AIARCH-130 — User Context

Tool calls shall execute under appropriate user or delegated service authorization.

---

## BANKOS-AIARCH-131 — No Privilege Elevation

The AI gateway shall not possess unrestricted credentials that allow the model to bypass end-user authorization for routine use.

---

# 19. Read vs Write Tools

Tools shall be classified.

## Read Tools

Examples:

- Retrieve customer
- Search policy
- Fetch report

## Low-Risk Write Tools

Examples:

- Create draft note
- Prepare draft case summary

## High-Impact Tools

Examples:

- Move funds
- Approve workflow
- Change privileges
- Revoke credentials
- Change production configuration

High-impact tools require stronger controls.

---

# 20. Human-in-the-Loop

High-impact AI-assisted actions shall use a pattern such as:

```text id="ai3"
AI Suggestion
    ↓
Human Review
    ↓
Explicit Approval
    ↓
Deterministic TOVARYN Authorization
    ↓
Execution
```

---

# 21. Action Confirmation

Conversational language such as:

> "Go ahead"

shall not by itself be treated as sufficient approval for every high-impact operation.

The execution layer shall require the same structured authorization and workflow that a non-AI interface would require.

---

# 22. Guardrails

Guardrails may operate at:

- Input
- Retrieval
- Tool selection
- Tool arguments
- Output

---

# 23. Input Guardrails

Potential controls include:

- Prompt injection detection
- Sensitive-data detection
- Disallowed-use detection
- Context limits

---

# 24. Retrieval Guardrails

Retrieval shall prevent unauthorized information from entering model context.

---

# 25. Tool Guardrails

Tool calls shall validate:

- Tool is allowed for the use case
- User is authorized
- Arguments are valid
- High-impact approval exists where required

---

# 26. Output Guardrails

AI output may be validated for:

- Required source references
- Structured schema
- Sensitive-data leakage
- Unsupported actions
- Unsafe content

---

# 27. Deterministic Controls

Security and authorization controls shall remain deterministic software controls.

The language model shall not be the final decision-maker for:

- Permission
- Authentication
- Tenant access
- Financial authority

---

# 28. Agent Architecture

Future TOVARYN agents may perform multi-step work.

Agent architecture shall include:

- Explicit objective
- Bounded tool set
- Execution limits
- State
- Approval checkpoints
- Audit
- Cancellation
- Timeout

---

# 29. Agent Memory

Agent or assistant memory shall have:

- Scope
- Owner
- Retention
- Access policy
- Deletion policy

Memory shall not become an uncontrolled copy of all customer or institutional data.

---

# 30. AI Session State

Transient conversational state may be retained for the current interaction where required.

Persistent operational memory shall require separate governance.

---

# 31. Model Output Status

AI output shall be treated as generated content unless validated against an authoritative system.

---

# 32. AI for Analytics

AI may explain or summarize governed reports.

The underlying metric engine remains authoritative for numerical results.

---

# 33. AI for Risk

AI may assist investigation but shall not convert probabilistic output into a final regulatory or disciplinary conclusion without an approved decision process.

---

# 34. AI for Treasury

AI may summarize liquidity and treasury data but shall not autonomously authorize transactions.

---

# 35. AI for Documents

Document intelligence may support:

- Classification
- Extraction
- Summary
- Comparison

Extracted fields requiring business action may require human verification.

---

# 36. AI for Developers

Developer AI may access:

- Architecture
- API contracts
- Documentation
- Approved source code

Production credentials and unrestricted customer data shall remain excluded by default.

---

# 37. Model Evaluation

Every material AI use case shall define an evaluation suite.

Possible dimensions:

- Factual accuracy
- Grounding
- Source correctness
- Policy compliance
- Tool correctness
- Refusal behavior
- Hallucination rate

---

# 38. Evaluation Data

Evaluation datasets shall use:

- Synthetic data
- Approved de-identified data
- Controlled real examples

according to security and privacy requirements.

---

# 39. Model Change

Changing a production model may require regression evaluation even if prompts remain unchanged.

---

# 40. Cost Management

AI usage shall expose:

- Requests
- Tokens
- Cost
- Model
- Use case
- Tenant where appropriate

Quotas may be applied.

---

# 41. Rate Limiting

AI workloads shall have separate rate limits and resource controls so they cannot exhaust critical banking service capacity.

---

# 42. Availability

Core TOVARYN operations shall not depend on AI availability unless explicitly designed otherwise.

Most AI features should fail independently.

---

# 43. AI Audit

Material AI records may include:

- User
- Use case
- Model
- Prompt version
- Retrieved sources
- Tool calls
- Guardrail outcomes
- Human approval
- Final execution reference

---

# 44. Prompt / Response Logging

Full prompt and response storage shall not be assumed.

Logging policy shall account for:

- Sensitive data
- Privacy
- Debugging
- Retention
- Provider agreements

---

# 45. Model Provider Security

External providers shall be assessed for:

- Data handling
- Data retention
- Training behavior
- Region
- Security controls
- Contractual requirements

---

# 46. Data Residency

AI routing may need to respect tenant or jurisdiction data-residency policy.

---

# 47. AI Incident Response

TOVARYN shall support rapid:

- Model disablement
- Use-case disablement
- Provider disablement
- Prompt rollback
- Tool revocation

---

# 48. Observability

AI telemetry shall include:

- Latency
- Error rate
- Model
- Cost
- Retrieval success
- Guardrail trigger
- Tool failure
- Human escalation

---

# 49. AI Resilience

Provider failure may result in:

- Fallback model
- Retry where safe
- User-visible temporary unavailability
- Non-AI workflow continuation

The appropriate behavior depends on use-case sensitivity.

---

# 50. AI Architecture Acceptance Criteria

AI Architecture is acceptable when:

1. Model access is governed centrally.
2. Retrieval respects authorization.
3. AI cannot elevate user privileges.
4. High-impact actions require deterministic controls.
5. Model/provider changes are evaluable.
6. Sensitive context is minimized.
7. AI activity is auditable where material.
8. Core banking operation can continue without non-essential AI.
9. Tool execution is bounded and permission-aware.
10. Provider and model use can be disabled rapidly.
