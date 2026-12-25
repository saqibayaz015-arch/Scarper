# Security hardening: FastAPI service boundary

## Changes in this branch

- FastAPI protected endpoints now reject requests when `FASTAPI_API_KEY` is unset.
- The `/health` endpoint reports `degraded` while API authentication is not configured.
- The Next.js FastAPI health check only treats the backend as healthy when it reports authentication enabled.
- Unit coverage asserts that missing, mismatched, and matching API keys are handled fail-closed.
- A GitHub Actions workflow runs the FastAPI Python unit tests on relevant pushes and pull requests.
- The FastAPI README and root environment example document the required shared secret.

## Deployment requirement

Set the same strong, randomly generated `FASTAPI_API_KEY` as a server-side secret in:
1. The FastAPI hosting environment.
2. The Vercel project environment.

Redeploy both services after configuring the secret. Never expose this value to browser code or commit it.

If the key is not configured, the FastAPI scraping endpoints intentionally return HTTP 401 and the Next.js health check reports the FastAPI service as unhealthy. The frontend's direct HTTP scraper remains the separate extraction path.

## Remaining launch blockers

This change does not add customer identity or multi-tenant authorization to the Next.js API. The current history GET/DELETE endpoints and scrape endpoints still require a real authentication/authorization design before public SaaS launch. Do not treat this branch as a complete SaaS security implementation.

Recommended next work:
- Choose and integrate an identity provider.
- Derive workspace identity from the authenticated server session, never from an untrusted request body.
- Scope all report reads/deletes and writes by workspace.
- Protect destructive history operations with explicit authorization.
- Add distributed rate limits and request quotas.
- Add integration tests for unauthenticated and cross-workspace access.
