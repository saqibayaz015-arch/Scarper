# Phase 3 — Apify Actor

This roadmap tracks implementation by sub-phase. Each sub-phase must use a dedicated branch and commits prefixed with `Phase 3.x:`. A sub-phase is complete only after its tests and review are recorded.

| Sub-phase | Scope | Status |
| --- | --- | --- |
| 3.1 | Apify Actor project setup, metadata, runtime scaffold, and documentation | **Completed** — PR #19 merged; Vercel Preview READY; 4/4 GitHub checks passed |
| 3.2 | Connect Actor input to Scarper FastAPI scraping service; validation and secure API-key handling | **Completed** — PR #20 merged (`d80457f`); GitHub checks and both Vercel deployments passed on main; live Actor run from main (build 0.1.4) saved `SCRAPE_RESULT` |
| 3.3 | Define and implement Actor input/output schema and dataset mapping | **Completed** — PR #22 merged (`57501fe`); 33/33 Actor tests passed in CI; live Actor run from main (build 0.1.6) saved `SCRAPE_RESULT` and one Dataset record |
| 3.4 | Apify platform integration and operational configuration | **Completed** — PR #24 merged (`003b0e0`); GitHub checks and both Vercel deployments passed on main; live Actor run from main (build 0.1.8, run `Zi2rGNMJ5q8E1I5Va`) saved `SCRAPE_RESULT` and one Dataset record. API key rotation is prepared (`apify_actor/OPERATIONS.md`) but **not yet performed**: it needs the owner's approval |
| 3.5 | Actor functional, failure, and security tests | Not started |
| 3.6 | Production release and end-to-end verification | Not started |

## Commit convention

Use descriptive, phase-scoped commit subjects, for example:

- `Phase 3.1: add Apify Actor project metadata`
- `Phase 3.1: scaffold Apify SDK runtime`
- `Phase 3.2: connect Actor to FastAPI scraper`

Do not mark a sub-phase complete merely because files were committed. Require passing automated checks and documented verification.
