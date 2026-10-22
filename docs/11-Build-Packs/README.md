---
id: BOS-IMPL-BUILD-PACKS-INDEX-001
title: Module Build Packs
version: 0.1.0
status: Draft
owner: Architecture, API, Data, Security and Quality Engineering
category: Implementation
parent: TOVARYN Implementation Documentation
last_updated: 2026-10-22
---

# Module build packs

This directory is the home for reviewed per-module release contract packs. The
specification is
[Module Contract Pack Specification](../09-Implementation/19-Module_Contract_Pack.md);
the copyable source is
[Module Implementation Pack](../../templates/Module_Implementation_Pack.md).

> **No module release pack has been reviewed or approved yet.** This index does
> not grant R0, R1, R2, R3, R4 or R5. A folder appearing here is not evidence of
> approval.

## Layout

```text
docs/11-Build-Packs/<module>/<release>/
  README.md                  # Filled template with requirement trace and decisions
  permissions.md             # Actor/action/resource/tenant/branch matrix
  state-machine.md           # Transitions, preconditions, concurrency and unknown paths
  data.md                    # Entities, fields, retention and migration plan
  integrations.md            # Exact provider version, mappings and evidence
  security-and-operations.md # Threats, telemetry, backup, runbooks and gates
```

Small modules may combine files, but every required section and reviewer must
remain traceable. Keep exact OpenAPI and event schemas under `schemas/openapi/`
and `schemas/events/` as the specification requires.

## Naming

- `<module>` is the stable module identifier from
  [Module Engineering Catalog](../09-Implementation/18-Module_Engineering_Catalog.md).
- `<release>` is a bounded slice such as `r1`, `mvp` or an approved release
  identifier. Do not use a date as a substitute for a scope decision.
- Folder names are lowercase and hyphenated.

## Review rules

- Copy the template; do not treat placeholder content as an approved contract.
- Record named reviewers, dates, scope and evidence in the pack.
- Product, architecture, security, integration, data and operations review the
  sections that apply to the slice.
- Missing bank/vendor facts block the affected feature. A model-generated
  approval string is not a signature.
- Do not put secrets, credentials, production customer data or unredacted
  provider responses in a pack.

## Release manifest

Tracked pack files are part of the release manifest. After adding or changing a
pack, regenerate the manifest:

```bash
npm run manifest:release
```

The manifest test fails when the manifest and tracked tree disagree.
