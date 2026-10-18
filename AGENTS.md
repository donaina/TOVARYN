# TOVARYN coding-agent instructions

Read `README.md`, `BUILD_STATUS.md`, `docs/02-Product/08-Expanded_Reference_MVP.md`, `docs/09-Implementation/15-Practical_Engineering_Backlog.md`, `docs/09-Implementation/16-IDE_Build_Handoff.md`, and `docs/09-Implementation/17-Full_Platform_Build_Program.md` and `docs/09-Implementation/21-GitHub_Delivery_Workflow.md` before editing. Read the relevant module PRD, ADR, API/DB/UX standards and OpenAPI for the current ticket. The user's current instruction outranks this file.

## Scope and authority

- Build one backlog ticket or a small dependent set at a time. State its ID, acceptance evidence and blockers. Do not silently implement a later phase or claim a release gate passed.
- The CBA remains authoritative for client, account, product and financial records. TOVARYN owns workflow, approval, operational request, case and audit records. Keep vendor-specific behavior inside the adapter.
- Use synthetic data until an institution authorizes otherwise. Do not send credentials, production customer records, logs containing personal data, database dumps or private keys to an AI provider or commit them. Use local placeholders and redacted fixtures.
- Do not invent Fineract endpoint semantics, status finality, idempotency or maker-checker behavior. Run and record deployed-version contract probes before CBA write implementation. A timeout after a write is `UNKNOWN` until resolved by enquiry or operator evidence. Never replay it blindly.
- Never introduce a funds movement, ledger posting, automatic activation, KYC approval or compliance conclusion without a separate approved contract and control design.
- No public exposure of databases, Fineract, Keycloak administration, container management or debug ports. Avoid changing other workloads on the Oracle VPS.

## Engineering discipline

- Keep TypeScript strict and validate untrusted input at the API boundary. Authorize tenant, branch, object and action server-side and re-check in the worker. Maker and checker must be different eligible people.
- Persist idempotency, external references, state transitions and audit evidence. Log correlation and outcome metadata, never secrets or full sensitive fields. Use parameterized queries and migrations; do not mutate the CBA database directly.
- Every material change updates its contract, tests and documentation. Add tests for authorization denial, duplicates, concurrency and failure modes where relevant, not only the success path.
- Run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` when relevant. Report actual results, not assumptions. Record any test that could not run and why.
- Treat `docs/09-Implementation/16-IDE_Build_Handoff.md` as the stage gate and handoff template. Stop the current phase at a failed gate, record evidence and fix the defect before proceeding.

For work after the reference MVP, use `docs/09-Implementation/18-Module_Engineering_Catalog.md`, `19-Module_Contract_Pack.md` and `20-Full_Build_Decision_Register.md`. Fill and review one module release contract pack before code; unresolved bank/vendor facts block that feature.

## GitHub traceability

For every bounded feature, bug fix, security remediation, migration, contract or material documentation change, use a linked GitHub issue, short-lived branch and PR. Open a draft PR when reviewable; keep fixes to that open PR, and use a new issue/PR for post-merge defects. Report the real PR URL/status and gate evidence. If GitHub is unavailable, prepare exact issue/PR text and say `PR not created`. Never fabricate approval, self-merge or deploy real-bank software from an agent run. Follow `docs/09-Implementation/21-GitHub_Delivery_Workflow.md`.
