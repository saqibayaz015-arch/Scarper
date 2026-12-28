# Scarper Apify Actor

Apify Actor adapter that sends a validated website scrape request to the Scarper FastAPI service.

## FastAPI connection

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

### Output

A successful run produces:

1. **Key-Value Store `SCRAPE_RESULT`**: the raw FastAPI JSON response, unchanged.
2. **Dataset**: one record for the website.

A scrape counts as successful only when at least one page was read (`pages[].ok`). Otherwise the run is marked **Failed**, the reason is in the run status message and log, and no Dataset record is written (`SCRAPE_RESULT` is still kept if the backend answered).

#### Dataset record fields

Empty values (`null`, `""`, `[]`, `{}`) are left out, so treat every field except `status`, `url`, `final_url`, `scraped_at` and `pages` as optional.

| Field | Meaning | Source in FastAPI response |
| --- | --- | --- |
| `status` | Always `success` | set by the Actor |
| `url` | Requested URL (normalised) | Actor input |
| `final_url` | URL actually scraped, after redirects | `target_url` |
| `domain` | Host without `www.` | `domain` |
| `title`, `description` | Site title and meta description | `site_title`, `site_description` |
| `http_status` | HTTP status of the first page | `pages[0].status` |
| `scraped_at` | When the Actor received the result (ISO 8601) | set by the Actor |
| `engine` | `http` or `browser` | `engine_used` |
| `cached` | `true` if served from the backend's 5-minute cache | `cached` |
| `duration_ms` | Backend processing time | `duration_ms` |
| `emails`, `phones`, `social_profiles` | Unique values as plain lists | `emails[].value`, `phones[].normalized`, `socials[].url` |
| `email_details`, `phone_details`, `social_details` | Full items with source and method | `emails`, `phones`, `socials` |
| `links`, `pages` | Discovered links and per-page results | `links`, `pages` |
| `summary`, `render_hint`, `warnings` | Counts and scrape notes | same names |

The FastAPI response has no page text/content, so the record has none.

Example (shortened):

```json
{
  "status": "success",
  "url": "https://example.com/",
  "final_url": "https://example.com/",
  "domain": "example.com",
  "title": "Example Domain",
  "http_status": 200,
  "scraped_at": "2026-01-01T00:00:00.000Z",
  "engine": "browser",
  "cached": false,
  "pages": [{ "url": "https://example.com/", "title": "Example Domain", "status": 200, "ok": true }]
}
```

See [OPERATIONS.md](./OPERATIONS.md) for limits, storage, troubleshooting and key rotation.

### Local validation

```bash
cd apify_actor
npm install
npm test
```

Run locally with the required environment variables and an Apify-compatible runtime. Never commit real API keys or place them in Actor input.
