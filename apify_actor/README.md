# Scarper Apify Actor

Apify Actor adapter that sends a validated website scrape request to the Scarper FastAPI service.

## Phase 3.2 — FastAPI connection

The Actor accepts one website URL and forwards supported scrape options to `POST /api/scrape`. FastAPI remains responsible for DNS-level public-network validation, scraping, and its own rate limits.

### Required Actor environment variables

Configure these in the Apify Actor's protected Environment variables / Secrets settings:

| Variable | Purpose |
| --- | --- |
| `SCARPER_FASTAPI_URL` | Base URL of the deployed FastAPI service (HTTPS required outside localhost). |
| `FASTAPI_API_KEY` | Same shared secret configured as `FASTAPI_API_KEY` on FastAPI. Store as a secret; never put it in Actor input. |

The Actor sends the secret only in the `X-API-Key` request header. It is never written to logs, input, dataset, or source control. Missing secrets fail closed. Redirects are disabled so the secret cannot be forwarded to a redirect destination.

### Input

Required: `url`. Optional fields mirror the FastAPI single-scrape request: `crawl_subpages`, `max_pages`, `scrape_socials`, `max_socials`, `engine`, and `force_refresh`.

The Actor validates URL syntax, scheme, embedded credentials, standard ports, hostname shape, and option types/ranges. FastAPI performs authoritative DNS/public-IP and redirect/subrequest safety checks.

### Result

The raw FastAPI JSON response is saved in the Actor Key-Value Store under `SCRAPE_RESULT`. Dataset field mapping and normalized output records are reserved for Phase 3.3.

### Local validation

```bash
cd apify_actor
npm install
npm test
```

Run locally with the required environment variables and an Apify-compatible runtime. Never commit real API keys or place them in Actor input.
