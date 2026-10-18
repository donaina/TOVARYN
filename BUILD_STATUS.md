# Build status — 2026-09-29

- B01 repository scaffold: implemented and locally verified: `npm ci`, lint, typecheck, 3 probe tests, full build, API liveness 200 and readiness 503 as designed.
- B00 VPS inventory: script prepared, but not run on user's Oracle VPS. Actual capacity and existing workloads unknown.
- B02 Fineract environment: not started; Docker is unavailable in this workspace.
- B03 deployed-version contract probes: read-only harness and local unit tests implemented; no live Fineract call or write proof yet.
- B04–B38: not implemented. No customer data, payments or production banking operations are enabled.

## First server-side commands

From a trusted shell on the VPS, run `bash scripts/vps-inventory.sh` and review output before choosing a Compose topology. To test only synthetic Fineract reads, populate the values in `.env.example` via your private environment, set `FINERACT_AUTH_HEADER` privately, then run `npm run probe:fineract`. The probe prints status metadata, never response bodies or credentials. Do not paste authorization tokens into chat.
