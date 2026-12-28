"""FastAPI server exposing the hybrid HTTP/2 + Playwright website contact scraper."""

from __future__ import annotations

import json
import os
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator, Dict, List, Literal, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from scraper import EngineMode, HybridScraperEngine
from security import SlidingWindowRateLimiter, UnsafeUrlError, verify_api_key

API_KEY = os.getenv("FASTAPI_API_KEY", "").strip() or None
# Set only while rotating keys; see apify_actor/OPERATIONS.md.
NEXT_API_KEY = os.getenv("FASTAPI_API_KEY_NEXT", "").strip() or None
MAX_BROWSER_CONTEXTS = max(1, min(12, int(os.getenv("MAX_BROWSER_CONTEXTS", "6"))))

engine_service = HybridScraperEngine(max_contexts=MAX_BROWSER_CONTEXTS)
rate_limiter = SlidingWindowRateLimiter()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    await engine_service.start()
    try:
        yield
    finally:
        await engine_service.stop()


ENABLE_FASTAPI_DOCS = os.getenv("ENABLE_FASTAPI_DOCS", "").strip().lower() == "true"

app = FastAPI(
    title="LinkScope FastAPI + Playwright Scraper",
    description=(
        "High-performance hybrid scraping backend combining async HTTP/2 extraction "
        "with a warm headless Chromium pool via Playwright for JavaScript-rendered websites."
    ),
    version="2.0.0",
    lifespan=lifespan,
    docs_url="/docs" if ENABLE_FASTAPI_DOCS else None,
    redoc_url="/redoc" if ENABLE_FASTAPI_DOCS else None,
    openapi_url="/openapi.json" if ENABLE_FASTAPI_DOCS else None,
)

allowed_origins = [
    origin.strip()
    for origin in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(",")
    if origin.strip() and origin.strip() != "*"
]

app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "X-API-Key"],
)


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first = forwarded.split(",", 1)[0].strip()
        if first:
            return first
    if request.client and request.client.host:
        return request.client.host
    return "anonymous"


async def require_api_key(x_api_key: Optional[str] = Header(default=None)) -> None:
    if not verify_api_key(API_KEY, x_api_key, NEXT_API_KEY):
        raise HTTPException(status_code=401, detail="Invalid or missing API key.")


def _enforce_rate_limit(request: Request, bucket: str, max_requests: int, window_sec: int = 60) -> None:
    allowed, retry_after = rate_limiter.check(f"{bucket}:{_client_ip(request)}", max_requests, window_sec)
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail=f"Too many requests. Please wait {retry_after}s before trying again.",
            headers={"Retry-After": str(retry_after)},
        )


class ScrapeRequest(BaseModel):
    url: str = Field(..., min_length=3, max_length=2048, description="Target website URL (http or https).")
    crawl_subpages: bool = Field(True, description="Automatically crawl contact and about subpages.")
    max_pages: int = Field(5, ge=1, le=8, description="Maximum pages to visit on the target website.")
    scrape_socials: bool = Field(True, description="Read public contact metadata from discovered social profiles.")
    max_socials: int = Field(8, ge=0, le=12, description="Maximum social profiles to inspect.")
    engine: EngineMode = Field(
        "auto",
        description="'auto' tries HTTP/2 first and escalates to Playwright for JS apps; 'fast' HTTP only; 'browser' always Playwright.",
    )
    force_refresh: bool = Field(False, description="Bypass the 5-minute in-memory LRU cache.")


class BatchScrapeRequest(BaseModel):
    urls: List[str] = Field(..., min_length=1, max_length=10, description="Up to 10 website URLs to scrape.")
    crawl_subpages: bool = Field(True)
    max_pages: int = Field(4, ge=1, le=8)
    scrape_socials: bool = Field(True)
    max_socials: int = Field(8, ge=0, le=12)
    engine: EngineMode = Field("auto")
    concurrency: int = Field(4, ge=1, le=6)
    force_refresh: bool = Field(False)


class EmailItem(BaseModel):
    value: str
    source_url: str
    method: str
    context: str
    platform: Optional[str] = None


class PhoneItem(BaseModel):
    raw: str
    normalized: str
    source_url: str
    method: str
    context: str
    platform: Optional[str] = None


class LinkItem(BaseModel):
    url: str
    text: str
    type: str
    source_url: str


class SocialItem(BaseModel):
    platform: str
    platform_label: str
    url: str
    handle: str
    source_url: str
    status: str
    status_note: str
    display_name: Optional[str] = None
    bio: Optional[str] = None
    emails: List[str] = []
    phones: List[str] = []
    external_links: List[str] = []


class PageItem(BaseModel):
    url: str
    title: str
    status: int
    ok: bool = True
    error: Optional[str] = None
    emails_found: int
    phones_found: int
    links_found: int


class RenderHint(BaseModel):
    likely_spa: bool = False
    reasons: List[str] = []


class ScrapeSummary(BaseModel):
    pages_crawled: int
    total_emails: int
    website_emails: int
    social_emails: int
    total_phones: int
    website_phones: int
    social_phones: int
    internal_links: int
    external_links: int
    social_profiles: int
    socials_extracted: int
    socials_restricted: int


class ScrapeResponse(BaseModel):
    target_url: str
    domain: str
    site_title: str
    site_description: str
    engine_used: Literal["fastapi-http", "fastapi-playwright"]
    cached: bool = False
    duration_ms: int = 0
    pages: List[PageItem]
    emails: List[EmailItem]
    phones: List[PhoneItem]
    links: List[LinkItem]
    socials: List[SocialItem]
    summary: ScrapeSummary
    render_hint: RenderHint = Field(default_factory=RenderHint)
    warnings: List[str] = []


@app.get("/health")
async def health() -> Dict[str, Any]:
    return {
        "status": "ok" if API_KEY else "degraded",
        "browser_ready": engine_service.pool.is_ready,
        "active_contexts": engine_service.pool.active_contexts,
        "max_contexts": engine_service.pool.max_contexts,
        "auth_enabled": API_KEY is not None,
    }


@app.post("/api/scrape", response_model=ScrapeResponse, dependencies=[Depends(require_api_key)])
async def scrape_endpoint(payload: ScrapeRequest, request: Request, response: Response) -> ScrapeResponse:
    _enforce_rate_limit(request, "single", max_requests=30, window_sec=60)
    try:
        data = await engine_service.scrape(
            raw_url=payload.url,
            crawl_subpages=payload.crawl_subpages,
            max_pages=payload.max_pages,
            scrape_socials=payload.scrape_socials,
            max_socials=payload.max_socials,
            engine=payload.engine,
            force_refresh=payload.force_refresh,
        )
        response.headers["X-Cache"] = "HIT" if data.get("cached") else "MISS"
        response.headers["X-Engine"] = str(data.get("engine_used", "fastapi-http"))
        return ScrapeResponse(**data)
    except UnsafeUrlError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=422, detail="Could not reach or render the target website.") from exc


@app.post("/api/scrape/batch", dependencies=[Depends(require_api_key)])
async def scrape_batch_endpoint(
    payload: BatchScrapeRequest,
    request: Request,
    stream: bool = Query(default=True, description="Set false to return a single JSON response."),
) -> Response:
    _enforce_rate_limit(request, "batch", max_requests=10, window_sec=60)

    if not stream:
        items: List[Dict[str, Any]] = []
        done_meta: Dict[str, Any] = {"total": len(payload.urls), "succeeded": 0, "failed": 0, "total_duration_ms": 0}
        async for event in engine_service.scrape_batch_stream(
            payload.urls,
            crawl_subpages=payload.crawl_subpages,
            max_pages=payload.max_pages,
            scrape_socials=payload.scrape_socials,
            max_socials=payload.max_socials,
            engine=payload.engine,
            concurrency=payload.concurrency,
            force_refresh=payload.force_refresh,
        ):
            if event.get("type") == "item":
                items.append(event)
            elif event.get("type") == "done":
                done_meta = event
        items.sort(key=lambda x: int(x.get("index", 0)))
        return JSONResponse(
            {
                "total": done_meta["total"],
                "succeeded": done_meta["succeeded"],
                "failed": done_meta["failed"],
                "total_duration_ms": done_meta["total_duration_ms"],
                "items": items,
            }
        )

    async def _ndjson_generator() -> AsyncIterator[bytes]:
        async for event in engine_service.scrape_batch_stream(
            payload.urls,
            crawl_subpages=payload.crawl_subpages,
            max_pages=payload.max_pages,
            scrape_socials=payload.scrape_socials,
            max_socials=payload.max_socials,
            engine=payload.engine,
            concurrency=payload.concurrency,
            force_refresh=payload.force_refresh,
        ):
            yield (json.dumps(event, separators=(",", ":")) + "\n").encode("utf-8")

    return StreamingResponse(
        _ndjson_generator(),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-cache, no-transform"},
    )
