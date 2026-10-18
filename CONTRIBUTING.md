# Contributing

Use Node 22 and `npm ci`. Run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` before review. Keep synthetic customer data in development. No Fineract write operation is enabled by the current scaffold. A changed API contract needs matching schema, permission, failure and audit review. Never commit `.env` or probe results containing customer data.

## GitHub workflow

Use a linked issue and short-lived branch for each bounded change. Open a draft PR with the repository template, add actual test evidence and request human review. Fixes to an open PR remain in that PR; post-merge fixes get a new linked issue and PR. Stage gates collect merged PRs. See [GitHub Delivery Workflow](docs/09-Implementation/21-GitHub_Delivery_Workflow.md).
