# LinkScope API Documentation

Complete reference for the LinkScope REST API endpoints for single-website scraping, streaming batch scraping, city-based Google Maps business discovery, and Neon PostgreSQL history management.

**Base URL (local):** `http://localhost:3000`  
**Interactive Docs:** `GET /docs` (password-protected via `DOCS_PASSWORD`)  
**OpenAPI 3.1 JSON Spec:** `GET /api/openapi` (requires `Authorization: Bearer <DOCS_TOKEN>`)

---

## General Notes

- **API Docs Protection:** Interactive docs live at `/docs` (not on the home page) and require `DOCS_PASSWORD` (or a one-time setup password on first launch when `DOCS_PASSWORD` is unset). `GET /api/openapi` and `GET /api/docs/content` require the short-lived `Authorization: Bearer` token returned by `POST /api/docs/auth`. Scraping and history routes are open for self-hosted/local use; place them behind auth or network controls before exposing publicly.
- **Hybrid Playwright Worker:** Set `FASTAPI_SCRAPER_URL` (and optional `FASTAPI_API_KEY`) to connect the FastAPI + Playwright service in `/fastapi_scraper`. In `auto` mode, static/SSR pages finish on the fast HTTP engine and JavaScript-rendered or challenge-blocked pages automatically escalate to a warm Chromium context (with a 30-second circuit breaker if the worker is offline).
- **Database:** When `DATABASE_URL` (Neon PostgreSQL) is configured via environment variables, non-cached scrape results are persisted automatically via Drizzle ORM. When unset, history endpoints return `{ "configured": false }`.
- **Google Maps Platform (`By Location`):** `POST /api/places/search` uses the official Places API (New) Text Search endpoint via `VITE_GOOGLE_MAPS_API_KEY` (or optional server-only `GOOGLE_MAPS_API_KEY`). Responses are returned live with `Cache-Control: no-store, no-cache, must-revalidate` and are never cached or persisted (subject to the [Google Maps Platform Terms of Service](https://cloud.google.com/maps-platform/terms?utm_campaign=gmp_mcp_codeassist_v1_aistudio)).
- **Caching:** Single-website results are cached in memory for **5 minutes** (LRU, max 150 entries) with in-flight request deduplication. Pass `"forceRefresh": true` to bypass the cache. Location search responses are never cached.
- **Rate Limits:** Per client IP sliding window:
  - `POST /api/scrape`: **25 requests / minute**
  - `POST /api/scrape/batch`: **10 requests / minute**
  - `POST /api/places/search`: **12 requests / minute**
  - When exceeded, the server returns `429 Too Many Requests` with a `Retry-After` header (in seconds).
- **Security Rules:** Only `http://` and `https://` URLs on standard ports (`80`, `443`) are allowed. Loopback, private, CGNAT, link-local, metadata, and reserved IP addresses are blocked on the initial URL, every redirect hop, every subpage, every social profile link, and every Chromium sub-request.

---

## Endpoints Summary

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/scrape` | Scrape a single website (contacts, socials, links) |
| `POST` | `/api/scrape/batch` | Scrape up to 10 websites concurrently (NDJSON stream or JSON) |
| `POST` | `/api/places/search` | Search businesses by city via Google Maps Places API (New) (live, no-store) |
| `GET` | `/api/history` | List saved scrape reports from Neon PostgreSQL |
| `DELETE` | `/api/history` | Delete all saved scrape reports |
| `DELETE` | `/api/history/{id}` | Delete one saved scrape report by UUID |
| `GET` | `/api/health` | Check API, Neon DB, and Playwright worker readiness |
| `GET` | `/api/openapi` | Fetch OpenAPI 3.1 JSON specification (requires docs Bearer token) |

---

## 1. Scrape Single Website

`POST /api/scrape`

Crawls the target homepage, optionally crawls priority contact/about subpages, extracts emails (including `mailto:`, JSON-LD, obfuscated, and Cloudflare-protected addresses), phone numbers (`tel:`, WhatsApp `wa.me`, JSON-LD, and formatted text), internal/external links, and reads public metadata from discovered social media profiles.

### Request Body (`application/json`)

| Field | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `url` | `string` | Yes | — | Target website URL (`https://` auto-prepended if omitted). |
| `renderMode` | `"auto" \| "fast" \| "browser"` | No | `"auto"` | Engine mode: `auto` (Fast HTTP + Playwright escalation), `fast` (HTTP only), `browser` (Playwright Chromium with HTTP fallback if unconfigured/unreachable). |
| `crawlSubpages` | `boolean` | No | `true` | Crawl priority contact, about, support, and legal pages (with common-path fallback when nav is JS-rendered). |
| `maxPages` | `number` | No | `4` | Total pages to crawl (`1` to `8`). |
| `scrapeSocials` | `boolean` | No | `true` | Read public metadata/contacts from discovered social profiles (up to 8). |
| `forceRefresh` | `boolean` | No | `false` | Bypass the 5-minute in-memory result cache. |

### Response Headers

- `X-Engine`: `http-fast`, `fastapi-http`, or `fastapi-playwright`
- `X-Cache`: `HIT` or `MISS`
- `X-DB-Saved`: `1` if saved to Neon PostgreSQL, otherwise `0`

### Example Request (`curl`)

```bash
curl -X POST http://localhost:3000/api/scrape \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://example.com",
    "crawlSubpages": true,
    "maxPages": 4,
    "scrapeSocials": true,
    "forceRefresh": false
  }'
```

### Example Response (`200 OK`)

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "targetUrl": "https://example.com/",
  "domain": "example.com",
  "siteTitle": "Example Domain",
  "siteDescription": "Example website description.",
  "scrapedAt": "2026-12-19T12:00:00.000Z",
  "durationMs": 420,
  "cached": false,
  "engineUsed": "http-fast",
  "options": {
    "crawlSubpages": true,
    "maxPages": 4,
    "scrapeSocials": true,
    "forceRefresh": false,
    "renderMode": "auto"
  },
  "pages": [
    {
      "url": "https://example.com/",
      "title": "Example Domain",
      "status": 200,
      "ok": true,
      "emailsFound": 1,
      "phonesFound": 1,
      "linksFound": 3
    }
  ],
  "emails": [
    {
      "value": "hello@example.com",
      "sourceUrl": "https://example.com/",
      "method": "mailto",
      "context": "website"
    }
  ],
  "phones": [
    {
      "raw": "+1 (415) 555-0199",
      "normalized": "+14155550199",
      "sourceUrl": "https://example.com/",
      "method": "tel",
      "context": "website"
    }
  ],
  "socials": [
    {
      "platform": "facebook",
      "platformLabel": "Facebook",
      "url": "https://facebook.com/example",
      "handle": "@example",
      "sourceUrl": "https://example.com/",
      "status": "extracted",
      "statusNote": "Read public profile metadata (1 email, 0 phone, 1 links).",
      "displayName": "Example",
      "bio": "Contact hello@example.com",
      "emails": ["hello@example.com"],
      "phones": [],
      "externalLinks": ["https://example.com/"]
    }
  ],
  "links": [
    {
      "url": "https://example.com/contact",
      "text": "Contact",
      "type": "internal",
      "sourceUrl": "https://example.com/"
    }
  ],
  "summary": {
    "pagesCrawled": 1,
    "totalEmails": 1,
    "websiteEmails": 1,
    "socialEmails": 0,
    "totalPhones": 1,
    "websitePhones": 1,
    "socialPhones": 0,
    "internalLinks": 1,
    "externalLinks": 0,
    "socialProfiles": 1,
    "socialsExtracted": 1,
    "socialsRestricted": 0
  },
  "warnings": []
}
```

### Error Responses

| Status | Meaning |
| --- | --- |
| `400` | Invalid JSON, missing `url`, unsupported scheme, or blocked private/local address. |
| `422` | Target domain could not be resolved, timed out, or failed to respond. |
| `429` | Per-IP rate limit exceeded (`Retry-After` header included). |

---

## 2. Scrape Multiple Websites (Batch)

`POST /api/scrape/batch`

Runs up to **10 unique websites** with bounded concurrency (**4 concurrent workers**). By default, returns a streaming **NDJSON** response (`application/x-ndjson`) so clients render each website as soon as it finishes. Append `?stream=false` for a single aggregated JSON response.

### Query Parameters

| Param | Type | Default | Description |
| --- | --- | --- | --- |
| `stream` | `"false"` \| omitted | streaming | Set `?stream=false` to receive one standard JSON object instead of NDJSON. |

### Request Body (`application/json`)

| Field | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `urls` | `string[] \| string` | Yes | — | Array of URLs, or a newline/comma-separated string (duplicates auto-removed, capped at 10). |
| `renderMode` | `"auto" \| "fast" \| "browser"` | No | `"auto"` | Engine routing applied to every website in the batch. |
| `crawlSubpages` | `boolean` | No | `true` | Crawl priority subpages for each website. |
| `maxPages` | `number` | No | `4` | Max pages per website (`1` to `8`). |
| `scrapeSocials` | `boolean` | No | `true` | Read public metadata from discovered social profiles. |
| `forceRefresh` | `boolean` | No | `false` | Bypass the 5-minute result cache. |

### Streaming NDJSON Events (default)

Each newline is an independent JSON object:

1. `{"type":"start","total":2,"urls":[{"index":0,"url":"https://example.com","domain":"example.com"}]}`
2. `{"type":"progress","index":0,"url":"https://example.com","domain":"example.com","status":"scanning"}`
3. `{"type":"item","index":0,"url":"https://example.com","domain":"example.com","status":"done","cached":false,"engineUsed":"http-fast","durationMs":410,"result":{...}}`  
   *(On per-site failure: `"status":"error","error":"..."` — other URLs continue normally.)*
4. `{"type":"done","total":2,"succeeded":1,"failed":1,"totalDurationMs":430}`

### Example Request (`?stream=false`)

```bash
curl -X POST "http://localhost:3000/api/scrape/batch?stream=false" \
  -H "Content-Type: application/json" \
  -d '{
    "urls": ["https://example.com", "https://iana.org"],
    "crawlSubpages": true,
    "maxPages": 3,
    "scrapeSocials": false
  }'
```

---

## 3. Search Businesses by City (Google Maps)

`POST /api/places/search`

Queries the official Google Maps Platform Places API (New) Text Search endpoint for cafes, restaurants, law firms, real estate agencies, or clinics in any city (up to 3 categories queried concurrently, deduplicated by Place ID). Responses are returned live with `Cache-Control: no-store, no-cache, must-revalidate` and are never stored in memory, browser storage, or Neon PostgreSQL. Pass returned `websiteUri` values to `POST /api/scrape` or `POST /api/scrape/batch` to extract public emails and social media links from each business website.

### Request Body (`application/json`)

| Field | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `city` | `string` | Yes | — | City or city + country name (`2` to `120` characters). |
| `categories` | `string[]` | Yes | — | One or more of: `"cafe"`, `"restaurant"`, `"lawyer"`, `"real_estate_agency"`, `"medical_clinic"`. |
| `pageSize` | `integer` | No | `10` | Results per category (`1` to `20`). |
| `pageToken` | `string` | No | — | `nextPageToken` from a prior **single-category** response to fetch the next page. |
| `languageCode` | `string` | No | `"en"` | Optional BCP-47 language code for returned text. |

### Response Headers

- `Cache-Control`: `no-store, no-cache, must-revalidate`

### Example Request (`curl`)

```bash
curl -X POST http://localhost:3000/api/places/search \
  -H "Content-Type: application/json" \
  -d '{
    "city": "Example City",
    "categories": ["cafe"],
    "pageSize": 5
  }'
```

### Example Response (`200 OK`)

```json
{
  "city": "Example City",
  "categories": ["cafe"],
  "pageSize": 1,
  "places": [
    {
      "id": "PLACE_ID_FROM_GOOGLE_MAPS",
      "category": "cafe",
      "categoryLabel": "Cafe",
      "displayName": "Example Business Name",
      "formattedAddress": "100 Example Street, Example City",
      "phone": "+00 000 000 0000",
      "websiteUri": "https://example.com/",
      "googleMapsUri": "https://maps.google.com/?cid=0",
      "location": { "lat": 0, "lng": 0 },
      "rating": 0,
      "userRatingCount": 0,
      "businessStatus": "OPERATIONAL"
    }
  ],
  "nextPageToken": null,
  "partialErrors": []
}
```

### Error Responses

| Status | Meaning |
| --- | --- |
| `400` | Invalid JSON, missing/invalid `city`, empty/unknown `categories`, or `pageToken` sent with multiple categories. |
| `403` | Upstream API key rejected or restricted (e.g. `code: "REFERRER_BLOCKED"`). |
| `429` | Per-IP rate limit exceeded (`Retry-After` header included) or Google Maps Platform quota reached (`quotaExceeded: true`). |
| `502` | Upstream Places API request failed. |
| `503` | Google Maps API key is not configured on the server (`code: "MISSING_API_KEY"`). |

---

## 4. List Saved History

`GET /api/history`

Returns the 25 most recent hydrated scrape reports stored in Neon PostgreSQL (`scrape_reports`, `scrape_contacts`, `scrape_social_profiles`, `scrape_links`).

```bash
curl http://localhost:3000/api/history
```

```json
{
  "configured": true,
  "items": []
}
```

---

## 5. Clear All History

`DELETE /api/history`

Deletes all saved scrape reports (child contacts, social profiles, and links cascade delete automatically).

```bash
curl -X DELETE http://localhost:3000/api/history
```

```json
{
  "configured": true,
  "cleared": true
}
```

---

## 6. Delete Single Report

`DELETE /api/history/{id}`

Deletes one saved scrape report by UUID (`ON DELETE CASCADE`).

```bash
curl -X DELETE http://localhost:3000/api/history/550e8400-e29b-41d4-a716-446655440000
```

| Status | Response |
| --- | --- |
| `200` | `{ "configured": true, "deleted": true }` |
| `400` | `{ "error": "Invalid report ID." }` |
| `404` | `{ "error": "Report not found." }` |
| `500` | `{ "error": "Could not delete report from the database." }` |

---

## 7. Health & Readiness

`GET /api/health`

Returns API, Neon PostgreSQL, and FastAPI + Playwright service readiness without exposing credentials or upstream URLs (`Cache-Control: no-store`).

```bash
curl http://localhost:3000/api/health
```

```json
{
  "status": "ok",
  "database": true,
  "playwrightService": {
    "configured": true,
    "healthy": true,
    "browserReady": true
  }
}
```

---

## 8. OpenAPI 3.1 Specification

`GET /api/openapi`

Returns the machine-readable OpenAPI 3.1 JSON specification (`Cache-Control: no-store`) suitable for importing into Postman, Insomnia, Swagger UI, or Scalar. Requires a valid docs session token obtained from `POST /api/docs/auth` with `{"password":"<DOCS_PASSWORD>"}` (returns `401` if missing, invalid, or expired).

```bash
curl http://localhost:3000/api/openapi \
  -H "Authorization: Bearer <DOCS_TOKEN>"
```
