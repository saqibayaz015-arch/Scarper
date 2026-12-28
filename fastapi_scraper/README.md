# LinkScope — FastAPI + Playwright Hybrid Scraper (v2)

High-performance Python scraping backend that combines:
- **Fast HTTP/2 tier (`httpx` + `lxml`)** for static & SSR websites (~150–450 ms)
- **Warm pooled Playwright Chromium** (started once in FastAPI lifespan, semaphore-bounded isolated contexts, parallel tabs, tracker/media/CSS blocking, adaptive SPA hydration wait, Shadow DOM & iframe extraction)
- **Automatic SPA escalation** (`engine: "auto"` detects empty `#root`/`#__next`/`#app`, `<noscript>` prompts, and HTTP 403/503 challenges and upgrades to Playwright automatically)
- **Single-flight deduplication & 5-minute LRU cache**
- **Streaming NDJSON batch scraping** (`POST /api/scrape/batch`)
- **Strict public-network checks** on initial URLs, redirects, subpages, and every Playwright sub-request

## Run Locally

```bash
cd fastapi_scraper
python3 -m venv .venv
source .venv/bin/activate  # On Windows: .venv\Scripts\activate
pip install -r requirements.txt
playwright install chromium
uvicorn main:app --host 0.0.0.0 --port 8000
```

## Run with Docker (Cloud Run / Railway / Render / VPS)

```bash
cd fastapi_scraper
docker build -t linkscope-fastapi .
docker run -p 8000:8000 \
  -e FASTAPI_API_KEY="replace-with-strong-random-secret" \
  -e ALLOWED_ORIGINS="https://your-linkscope-app.example" \
  linkscope-fastapi
```

## Connect to LinkScope Next.js App

Add these server-only variables in **Settings → Secrets** (or `.env.local` locally):

```bash
FASTAPI_SCRAPER_URL="https://your-fastapi-service-url"
FASTAPI_API_KEY="replace-with-strong-random-secret"
```

Once configured, LinkScope automatically escalates JavaScript-heavy websites in **Auto** mode (and always renders in Chromium when **Playwright JS** mode is selected).

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8000` | Server port |
| `FASTAPI_API_KEY` | required | Strong shared secret checked via `X-API-Key`; protected endpoints fail closed when unset |
| `FASTAPI_API_KEY_NEXT` | unset | Second key accepted only during a key rotation (32+ characters); remove afterwards |
| `ALLOWED_ORIGINS` | `http://localhost:3000` | Comma-separated allowed CORS origins |
| `MAX_BROWSER_CONTEXTS` | `6` | Maximum concurrent Playwright browser contexts |
| `CHROMIUM_NO_SANDBOX` | unset (`1` in Docker) | Set `1` in restricted container runtimes |
| `ENABLE_FASTAPI_DOCS` | unset (disabled) | Set `true` to expose FastAPI `/docs`, `/redoc`, and `/openapi.json` |

## Endpoints

- `GET /health` — Readiness and active browser context count
- `POST /api/scrape` — Single website scrape (`engine`: `"auto"` \| `"fast"` \| `"browser"`)
- `POST /api/scrape/batch` — Up to 10 URLs (NDJSON stream by default, `?stream=false` for JSON)
