---
name: Build task
about: A bounded build ticket (B-ticket or module release slice)
title: "[B00] "
labels: ["type:feature"]
---

## Ticket

- ID / stage (S0–S5) or wave (W0–W15):
- Module:
- Owner / reviewer:

## Requirements

- PRD / requirement IDs:
- ADR / contract pack links (required before R0):

## Scope

- In scope (smallest vertical slice):
- Explicitly out of scope:

## Authority and permissions

- System of record per affected field:
- Actor / action / tenant / branch / product scope:
- Maker-checker separation:

## State, failure and unknown outcome

- State machine / allowed transitions:
- Idempotency and duplicate handling:
- Timeout / `UNKNOWN` enquiry and operator path (no blind retry):

## Acceptance evidence (must be real)

- Positive:
- Negative / denial:
- Duplicate / concurrency / timeout:
- Gate (G0–G4 / R0–R5):

## Dependencies and blockers

- Depends on:
- Blocked by (decision register Dxx / proposed ADR):
