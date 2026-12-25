# Security hardening: FastAPI boundary and Neon Auth

## Changes in this branch

- FastAPI protected endpoints fail closed when `FASTAPI_API_KEY` is missing.
- FastAPI health reports `degraded` while API authentication is not configured.
- The Next.js FastAPI health check requires `auth_enabled=true`.
- Python unit tests cover missing, mismatched, and matching API keys.
- Scrape report parent and child records are written atomically and idempotently.
- Neon Managed Better Auth is provisioned on the isolated preview database branch.
- The Next.js app now has email/password sign-up, sign-in, sign-out, server session lookup, and page middleware.
- Scrape, batch scrape, Google Places search, and history APIs reject requests without a valid session.
- Scrape history reads, deletes, and writes are scoped to the authenticated user ID.
- A database migration adds `scrape_reports.user_id` and an index. Existing legacy rows stay unowned (NULL) and are intentionally not exposed to newly created accounts.
- A GitHub Actions web build workflow validates the app using build-only dummy Auth settings.

## Preview configuration

The Vercel preview branch requires:
- `NEON_AUTH_BASE_URL`: Auth URL for the isolated Neon preview branch.
- `NEON_AUTH_COOKIE_SECRET`: server-only secret with at least 32 characters.
- `FASTAPI_API_KEY`: same strong server-side key on the frontend and FastAPI host.

Neon Auth is provisioned only on the preview database branch. Production Auth has not been enabled.

## Database migration

Apply `drizzle/0001_add_scrape_report_user_id.sql` before deploying this branch to any environment. It has been applied to the isolated Neon preview branch only. Do not run it against production until the PR is reviewed and approved.

## Remaining launch blockers

- Verify sign-up, sign-in, sign-out, session restoration, and direct unauthenticated API calls against the live preview.
- Confirm email verification and configure custom SMTP before production.
- Add workspace/organization membership and workspace-scoped authorization if accounts will share data.
- Review legacy history handling; unowned rows are not automatically assigned to an account.
- Add distributed rate limits and usage quotas.
- Add integration tests for unauthenticated and cross-user access.
- Confirm FastAPI key rotation and host configuration before enabling browser-rendered scraping.

This branch is a preview implementation only. It has not been merged or deployed to production.
