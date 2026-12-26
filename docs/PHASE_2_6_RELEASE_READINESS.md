# Phase 2.6 — Final QA and Release Readiness

## Automated checks enforced by GitHub Actions

The `Phase 2.6 Release QA` workflow runs for every pull request targeting `main` and every push to `main`.

- Web: all tests under `lib` via `bun run test:unit`.
- Web: ESLint.
- Web: Next.js production build.
- FastAPI: Python `unittest` discovery for all `test_*.py` files.
- Google Sheets sync: `bun run test:sheet-sync`.

The workflow uses dummy Auth configuration only for build/test execution. It does not access production credentials or modify any database.

## Release gates requiring an authorized live environment

These checks cannot be truthfully marked complete by static code review or CI alone:

1. Apply workspace migrations `0004_workspace_foundation.sql` and `0005_workspace_report_isolation.sql` to the intended production Neon branch, only after explicit production-migration approval and a verified backup/rollback plan.
2. Verify first-login personal workspace creation with a real authenticated browser session.
3. Verify two separate accounts cannot read, delete, or clear one another's scrape history.
4. Run a production single-URL scrape and a multi-URL batch scrape; verify persisted results and per-URL statuses.
5. Verify monthly quota usage increments correctly and requests over the configured limit are rejected.
6. Verify history detail, individual delete, and clear-history behavior with test data.
7. Verify the intended Vercel production deployment and perform a post-deployment smoke test.

## Release decision

Phase 2.6 is ready to close only when the automated workflow is green and all applicable live release gates above have evidence recorded. Production database changes and production deployment are intentionally not performed by this CI workflow.
