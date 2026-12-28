# Scarper Actor operations

## Configuration

| Setting | Value | Where |
| --- | --- | --- |
| Source | `apify_actor` folder of this repository, branch `main` | Actor version `0.1` |
| Build tag | `latest` | Actor version `0.1` |
| Memory | 256 MB default, 128 MB minimum, 512 MB maximum | `.actor/actor.json` |
| Run timeout | 300 seconds | Actor default run options |
| Backend request timeout | 120 seconds | `src/fastapi-client.js` |
| `SCARPER_FASTAPI_URL` | backend base URL (not secret) | Actor environment variables |
| `FASTAPI_API_KEY` | secret | Actor environment variables, marked **Secret** |

The memory limits and timeout are enough because the Actor only calls the backend; no browser runs inside Apify.

A push to `main` does **not** rebuild the Actor. After merging, start a build (Actor page, **Source**, **Build**).

## Dependencies

`package-lock.json` pins every dependency and the image installs with `npm ci`. Update both together.

Known risk (audited December 2026): `npm audit --omit=dev` reports 17 findings (15 high, 2 moderate) in libraries pulled in by the Apify SDK 3.x. The only offered fix is the breaking upgrade to SDK 4. The Actor itself only calls the Scarper backend and Apify storage and does not use the SDK's crawling or HTML parsing features, but re-check this when upgrading.

## Storage

- Key-Value Store `INPUT`: the run input. `SCRAPE_RESULT`: raw backend response.
- Dataset: one record per successful run. Failed runs write none.
- Unnamed storages are deleted after the account's data retention period (7 days on the Free plan). Export anything you need to keep.

## Troubleshooting failed runs

The run status message carries the reason.

| Message | Meaning | Action |
| --- | --- | --- |
| `Missing FASTAPI_API_KEY secret` / `Missing SCARPER_FASTAPI_URL` | environment variable missing | set it on the version, rebuild |
| `HTTP 401` | key does not match the backend | compare the two secrets, see rotation below |
| `HTTP 400` | unsafe or private address rejected | use a public website |
| `HTTP 422` | website not reachable | check the address |
| `HTTP 429` | backend rate limit (30 requests/minute per IP) | wait, then retry |
| no readable page | every page failed (for example 404 or blocked) | check the URL |
| timeout | backend took longer than 120 seconds | lower `max_pages`, or use `engine: fast` |

Never paste keys into input, issues, commits or chat.

## Rotating the API key

Changing production variables and removing the old key need the owner's approval. The order below has no downtime.

1. Generate a new random key of at least 32 characters in a password manager.
2. Vercel project `scarper-fastapi`: add `FASTAPI_API_KEY_NEXT` (Production, Sensitive) with the new key. Redeploy. Both keys now work.
3. Apify: set the `FASTAPI_API_KEY` secret on version `0.1` to the new key, rebuild, and run a test.
4. Vercel project `scarper`: set `FASTAPI_API_KEY` (Production) to the new key. Redeploy and test a scrape in the web app.
5. Check any other caller of the backend (for example GitHub Actions secrets).
6. Only after all tests pass: in `scarper-fastapi`, set `FASTAPI_API_KEY` to the new key, delete `FASTAPI_API_KEY_NEXT`, and redeploy. The old key is now revoked.
7. Confirm a request with the old key returns `401`.

Preview deployments should use their own key, not the production one.
