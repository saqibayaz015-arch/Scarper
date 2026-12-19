"""High-performance hybrid scraping engine: async HTTP/2 fast path + pooled Playwright Chromium."""

from __future__ import annotations

import asyncio
import os
import time
from collections import OrderedDict
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator, Dict, List, Literal, Optional, Tuple
from urllib.parse import urljoin, urlparse

import httpx
from playwright.async_api import (
    Browser,
    BrowserContext,
    Page,
    Playwright,
    Route,
    async_playwright,
)

from extract import (
    build_common_contact_fallbacks,
    build_summary,
    deduplicate_phones,
    discover_contact_subpages,
    extract_contacts_from_signals,
    parse_html_once,
)
from security import UnsafeUrlError, validate_public_url

EngineMode = Literal["auto", "fast", "browser"]

CACHE_TTL_SECONDS = 300.0
CACHE_MAX_ITEMS = 200
MAX_HTML_BYTES = 2_000_000
MAX_REDIRECTS = 5
MAX_SOCIALS_DISCOVERED = 20

DEFAULT_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)

BLOCKED_RESOURCE_TYPES = frozenset(
    {"image", "media", "font", "stylesheet", "texttrack", "eventsource", "websocket"}
)

BLOCKED_TRACKER_HOSTS = (
    "google-analytics.com",
    "googletagmanager.com",
    "doubleclick.net",
    "googlesyndication.com",
    "connect.facebook.net",
    "hotjar.com",
    "clarity.ms",
    "analytics.tiktok.com",
    "fullstory.com",
    "segment.io",
    "cdn.segment.com",
    "intercom.io",
    "widget.intercom.io",
    "ads-twitter.com",
    "snap.licdn.com",
    "bat.bing.com",
)

LOGIN_WALL_SEGMENTS = ("/login", "/checkpoint", "/authwall", "/accounts/login")

_DOM_EXTRACT_SCRIPT = """() => {
  const anchors = [];
  const cfHex = [];
  const attrEmails = [];
  const attrPhones = [];
  const jsonBlocks = [];
  const textParts = [];
  const seenAnchors = new Set();

  const walk = (root) => {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeType === Node.TEXT_NODE) {
        const parentTag = node.parentElement ? node.parentElement.tagName : '';
        if (parentTag !== 'SCRIPT' && parentTag !== 'STYLE' && parentTag !== 'NOSCRIPT' && parentTag !== 'SVG' && parentTag !== 'TEMPLATE') {
          const val = node.nodeValue ? node.nodeValue.trim() : '';
          if (val) textParts.push(val);
        }
        continue;
      }

      const el = node;
      const tag = el.tagName;
      if (tag === 'A' && el.hasAttribute('href')) {
        const href = (el.getAttribute('href') || '').trim();
        const abs = el.href || '';
        const key = href + '|' + abs;
        if (!seenAnchors.has(key) && anchors.length < 400) {
          seenAnchors.add(key);
          anchors.push({
            href,
            abs,
            text: (el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '').replace(/\\s+/g, ' ').trim().slice(0, 120),
          });
        }
      }

      const cf = el.getAttribute && el.getAttribute('data-cfemail');
      if (cf) cfHex.push(cf);

      if (el.getAttribute) {
        for (const a of ['data-email', 'data-mail', 'data-contact-email']) {
          const v = el.getAttribute(a);
          if (v) attrEmails.push(v);
        }
        for (const a of ['data-phone', 'data-tel', 'data-whatsapp']) {
          const v = el.getAttribute(a);
          if (v) attrPhones.push(v);
        }
        const prop = (el.getAttribute('itemprop') || '').toLowerCase();
        if (prop === 'email') attrEmails.push(el.getAttribute('content') || el.textContent || '');
        if (prop === 'telephone') attrPhones.push(el.getAttribute('content') || el.textContent || '');
      }

      if (tag === 'SCRIPT') {
        const stype = (el.getAttribute('type') || '').toLowerCase();
        const sid = el.id || '';
        if (stype.includes('ld+json') || sid === '__NEXT_DATA__' || sid === '__NUXT_DATA__') {
          const body = el.textContent || '';
          if (body && body.length <= 500000) jsonBlocks.push(body);
        }
      }

      if (el.shadowRoot) {
        walk(el.shadowRoot);
      }
    }
  };

  walk(document.documentElement || document.body);
  const title = (document.title || '').trim();
  const metaDescEl = document.querySelector('meta[name="description"], meta[property="og:description"], meta[name="twitter:description"]');
  const description = metaDescEl ? (metaDescEl.getAttribute('content') || '').trim() : '';

  return {
    title,
    description,
    visibleText: textParts.join(' '),
    anchors,
    cfHex,
    attrEmails,
    attrPhones,
    jsonBlocks,
  };
}"""


def _is_tracker_host(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return any(host == blocked or host.endswith(f".{blocked}") for blocked in BLOCKED_TRACKER_HOSTS)


async def _intercept_route(route: Route) -> None:
    req = route.request
    if req.resource_type in BLOCKED_RESOURCE_TYPES:
        await route.abort("blockedbyclient")
        return

    url = req.url
    lower = url.lower()
    if lower.startswith(("data:", "blob:")):
        if req.resource_type in {"document", "iframe", "xhr", "fetch"}:
            await route.abort("blockedbyclient")
            return
        await route.continue_()
        return

    if not lower.startswith(("http://", "https://")):
        await route.abort("blockedbyclient")
        return

    if _is_tracker_host(url):
        await route.abort("blockedbyclient")
        return

    try:
        await validate_public_url(url, allow_bare_domain=False)
    except UnsafeUrlError:
        await route.abort("blockedbyclient")
        return

    await route.continue_()


class PlaywrightBrowserPool:
    """Maintains one warm Chromium process and serves semaphore-bounded isolated contexts."""

    def __init__(self, max_contexts: int = 6) -> None:
        self._max_contexts = max(1, max_contexts)
        self._semaphore = asyncio.Semaphore(self._max_contexts)
        self._lock = asyncio.Lock()
        self._playwright: Optional[Playwright] = None
        self._browser: Optional[Browser] = None
        self._active_contexts = 0

    @property
    def is_ready(self) -> bool:
        return self._browser is not None and self._browser.is_connected()

    @property
    def active_contexts(self) -> int:
        return self._active_contexts

    @property
    def max_contexts(self) -> int:
        return self._max_contexts

    async def start(self) -> None:
        async with self._lock:
            if self._browser is not None and self._browser.is_connected():
                return
            await self._close_unlocked()
            self._playwright = await async_playwright().start()
            launch_args = [
                "--disable-dev-shm-usage",
                "--disable-gpu",
                "--disable-background-networking",
                "--disable-extensions",
                "--disable-sync",
                "--no-first-run",
                "--mute-audio",
                "--disable-blink-features=AutomationControlled",
            ]
            if os.getenv("CHROMIUM_NO_SANDBOX") == "1":
                launch_args.extend(["--no-sandbox", "--disable-setuid-sandbox"])
            self._browser = await self._playwright.chromium.launch(
                headless=True,
                args=launch_args,
            )

    async def _close_unlocked(self) -> None:
        if self._browser is not None:
            try:
                await self._browser.close()
            except Exception:
                pass
            self._browser = None
        if self._playwright is not None:
            try:
                await self._playwright.stop()
            except Exception:
                pass
            self._playwright = None

    async def stop(self) -> None:
        async with self._lock:
            await self._close_unlocked()

    @asynccontextmanager
    async def acquire_context(self) -> AsyncIterator[BrowserContext]:
        await self._semaphore.acquire()
        context: Optional[BrowserContext] = None
        try:
            if not self.is_ready:
                await self.start()
            assert self._browser is not None
            context = await self._browser.new_context(
                user_agent=DEFAULT_USER_AGENT,
                viewport={"width": 1366, "height": 900},
                locale="en-US",
                java_script_enabled=True,
                bypass_csp=False,
                ignore_https_errors=False,
            )
            await context.route("**/*", _intercept_route)
            self._active_contexts += 1
            yield context
        finally:
            if context is not None:
                self._active_contexts = max(0, self._active_contexts - 1)
                try:
                    await context.close()
                except Exception:
                    pass
            self._semaphore.release()


class HybridScraperEngine:
    """Two-tier scraper combining async HTTP/2 fetching with pooled Playwright rendering."""

    def __init__(self, max_contexts: int = 6) -> None:
        self.pool = PlaywrightBrowserPool(max_contexts=max_contexts)
        self._http: Optional[httpx.AsyncClient] = None
        self._cache: OrderedDict[str, Tuple[float, Dict[str, Any]]] = OrderedDict()
        self._in_flight: Dict[str, asyncio.Task[Dict[str, Any]]] = {}

    async def start(self) -> None:
        if self._http is None:
            self._http = httpx.AsyncClient(
                http2=True,
                follow_redirects=False,
                limits=httpx.Limits(max_connections=80, max_keepalive_connections=25),
                headers={
                    "User-Agent": DEFAULT_USER_AGENT,
                    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                    "Accept-Language": "en-US,en;q=0.9",
                    "Upgrade-Insecure-Requests": "1",
                    "Sec-Fetch-Dest": "document",
                    "Sec-Fetch-Mode": "navigate",
                    "Sec-Fetch-Site": "none",
                },
            )
        # Pre-warm Chromium on boot so the first browser request is instant.
        await self.pool.start()

    async def stop(self) -> None:
        for task in list(self._in_flight.values()):
            task.cancel()
        self._in_flight.clear()
        await self.pool.stop()
        if self._http is not None:
            await self._http.aclose()
            self._http = None

    def _get_cache(self, key: str) -> Optional[Dict[str, Any]]:
        entry = self._cache.get(key)
        if entry is None:
            return None
        expires_at, data = entry
        if expires_at <= time.monotonic():
            self._cache.pop(key, None)
            return None
        self._cache.move_to_end(key)
        return data

    def _set_cache(self, key: str, data: Dict[str, Any]) -> None:
        if len(self._cache) >= CACHE_MAX_ITEMS:
            self._cache.popitem(last=False)
        self._cache[key] = (time.monotonic() + CACHE_TTL_SECONDS, data)

    async def _safe_http_fetch(
        self,
        initial_url: str,
        *,
        timeout: float = 6.5,
        retries: int = 1,
        max_bytes: int = MAX_HTML_BYTES,
    ) -> Tuple[str, int, str]:
        assert self._http is not None
        last_exc: Optional[Exception] = None

        for attempt in range(retries + 1):
            current = initial_url
            try:
                for hop in range(MAX_REDIRECTS + 1):
                    await validate_public_url(current, allow_bare_domain=False)
                    async with self._http.stream("GET", current, timeout=timeout) as resp:
                        if 300 <= resp.status_code < 400:
                            location = resp.headers.get("location")
                            if not location:
                                return current, resp.status_code, ""
                            if hop == MAX_REDIRECTS:
                                raise RuntimeError("Too many redirects while loading page.")
                            current = urljoin(current, location)
                            continue

                        ctype = (resp.headers.get("content-type") or "").lower()
                        if ctype and not any(
                            tok in ctype
                            for tok in ("text/", "application/xhtml", "application/xml", "application/json")
                        ):
                            return current, resp.status_code, ""

                        chunks: List[bytes] = []
                        total = 0
                        async for chunk in resp.aiter_bytes():
                            total += len(chunk)
                            if total > max_bytes:
                                keep = max_bytes - (total - len(chunk))
                                if keep > 0:
                                    chunks.append(chunk[:keep])
                                break
                            chunks.append(chunk)

                        encoding = resp.encoding or "utf-8"
                        html = b"".join(chunks).decode(encoding, errors="replace")
                        if resp.status_code in {502, 503, 504} and attempt < retries:
                            break
                        return current, resp.status_code, html
                await asyncio.sleep(0.25 * (attempt + 1))
            except UnsafeUrlError:
                raise
            except Exception as exc:
                last_exc = exc
                if attempt < retries:
                    await asyncio.sleep(0.25 * (attempt + 1))
                    continue
                raise

        if last_exc is not None:
            raise last_exc
        raise RuntimeError("Failed to fetch target URL.")

    async def _scrape_fast_http(
        self,
        target_url: str,
        base_host: str,
        *,
        crawl_subpages: bool,
        max_pages: int,
        scrape_socials: bool,
        max_socials: int,
    ) -> Tuple[Dict[str, Any], bool]:
        warnings: List[str] = []
        pages: List[Dict[str, Any]] = []
        all_emails: Dict[str, Dict[str, Any]] = {}
        all_phones: List[Dict[str, Any]] = []
        all_links: Dict[str, Dict[str, Any]] = {}
        discovered_socials: Dict[str, Dict[str, str]] = {}

        def merge(data: Dict[str, Any]) -> None:
            for em in data["emails"]:
                all_emails.setdefault(em["value"], em)
            all_phones.extend(data["phones"])
            for lk in data["links"]:
                if lk["url"] not in all_links and len(all_links) < 250:
                    all_links[lk["url"]] = lk
            for sc in data["socials"]:
                key = sc["url"].lower()
                if key not in discovered_socials and len(discovered_socials) < MAX_SOCIALS_DISCOVERED:
                    discovered_socials[key] = sc

        home_url, home_status, home_html = await self._safe_http_fetch(target_url, timeout=6.0, retries=1)
        site_title = base_host
        site_description = ""
        spa_info: Dict[str, Any] = {"likely_spa": False, "reasons": []}

        if not home_html:
            spa_info = {"likely_spa": True, "reasons": [f"Empty HTML (HTTP {home_status})"]}
            pages.append(
                {
                    "url": home_url,
                    "title": base_host,
                    "status": home_status,
                    "ok": False,
                    "error": f"No HTML content returned (HTTP {home_status}).",
                    "emails_found": 0,
                    "phones_found": 0,
                    "links_found": 0,
                }
            )
        else:
            home_data = parse_html_once(home_html, home_url, base_host, "website", status_code=home_status)
            site_title = home_data["title"] or base_host
            site_description = home_data["description"]
            spa_info = home_data["spa"]
            merge(home_data)
            pages.append(
                {
                    "url": home_url,
                    "title": site_title,
                    "status": home_status,
                    "ok": 200 <= home_status < 400,
                    "error": None,
                    "emails_found": len(home_data["emails"]),
                    "phones_found": len(home_data["phones"]),
                    "links_found": len(home_data["links"]),
                }
            )

        # If homepage clearly needs browser rendering in auto mode, signal early before wasting subpage requests.
        needs_browser = bool(spa_info["likely_spa"]) or (
            home_status >= 400 and len(all_emails) == 0 and len(all_phones) == 0
        )

        if crawl_subpages and max_pages > 1 and not needs_browser:
            candidates = discover_contact_subpages(list(all_links.values()), home_url, max_pages - 1)
            if not candidates:
                candidates = build_common_contact_fallbacks(home_url, min(2, max_pages - 1))

            sub_sem = asyncio.Semaphore(5)

            async def _fetch_sub(sub_url: str) -> None:
                async with sub_sem:
                    try:
                        s_url, s_status, s_html = await self._safe_http_fetch(sub_url, timeout=4.0, retries=0)
                        if not s_html or s_status >= 400:
                            return
                        s_data = parse_html_once(s_html, s_url, base_host, "website", status_code=s_status)
                        merge(s_data)
                        pages.append(
                            {
                                "url": s_url,
                                "title": s_data["title"] or urlparse(s_url).path or s_url,
                                "status": s_status,
                                "ok": True,
                                "error": None,
                                "emails_found": len(s_data["emails"]),
                                "phones_found": len(s_data["phones"]),
                                "links_found": len(s_data["links"]),
                            }
                        )
                    except Exception:
                        pass

            await asyncio.gather(*(_fetch_sub(u) for u in candidates))

        social_results: List[Dict[str, Any]] = []
        if not needs_browser:
            social_results = await self._enrich_socials_http(
                list(discovered_socials.values()),
                scrape_socials=scrape_socials,
                max_socials=max_socials,
                all_emails=all_emails,
                all_phones=all_phones,
            )

        deduped_phones = deduplicate_phones(all_phones)
        emails_list = list(all_emails.values())
        links_list = list(all_links.values())

        if (
            not needs_browser
            and len(emails_list) == 0
            and len(deduped_phones) == 0
            and len(discovered_socials) == 0
            and sum(1 for l in links_list if l["type"] == "internal") < 2
        ):
            needs_browser = True
            spa_info["reasons"] = list(spa_info.get("reasons", [])) + ["Sparse links and no contacts in static HTML"]

        payload: Dict[str, Any] = {
            "target_url": home_url,
            "domain": base_host,
            "site_title": site_title,
            "site_description": site_description,
            "engine_used": "fastapi-http",
            "cached": False,
            "pages": pages,
            "emails": emails_list,
            "phones": deduped_phones,
            "links": links_list,
            "socials": social_results,
            "summary": build_summary(pages, emails_list, deduped_phones, links_list, social_results),
            "render_hint": {
                "likely_spa": bool(spa_info.get("likely_spa")),
                "reasons": list(spa_info.get("reasons", [])),
            },
            "warnings": warnings,
        }
        return payload, needs_browser

    async def _enrich_socials_http(
        self,
        social_list: List[Dict[str, str]],
        *,
        scrape_socials: bool,
        max_socials: int,
        all_emails: Dict[str, Dict[str, Any]],
        all_phones: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        results: List[Optional[Dict[str, Any]]] = [None] * len(social_list)
        sem = asyncio.Semaphore(5)

        async def _run(idx: int, social: Dict[str, str]) -> None:
            if not scrape_socials or idx >= max_socials:
                results[idx] = {
                    **social,
                    "status": "skipped",
                    "status_note": "Skipped due to scan settings or max_socials limit.",
                    "display_name": None,
                    "bio": None,
                    "emails": [],
                    "phones": [],
                    "external_links": [],
                }
                return

            if social["platform"] == "whatsapp":
                wa_phone = social["handle"] if social["handle"].startswith("+") else ""
                if wa_phone:
                    all_phones.append(
                        {
                            "raw": wa_phone,
                            "normalized": wa_phone,
                            "source_url": social["url"],
                            "method": "whatsapp",
                            "context": "social",
                            "platform": "whatsapp",
                        }
                    )
                results[idx] = {
                    **social,
                    "status": "extracted",
                    "status_note": "WhatsApp number decoded directly from link.",
                    "display_name": f"WhatsApp ({social['handle']})",
                    "bio": None,
                    "emails": [],
                    "phones": [wa_phone] if wa_phone else [],
                    "external_links": [],
                }
                return

            async with sem:
                try:
                    s_url, s_status, s_html = await self._safe_http_fetch(
                        social["url"], timeout=4.0, retries=0, max_bytes=1_000_000
                    )
                    if not s_html or s_status >= 400:
                        results[idx] = {
                            **social,
                            "status": "restricted",
                            "status_note": f"Blocked automated HTTP request (HTTP {s_status}).",
                            "display_name": None,
                            "bio": None,
                            "emails": [],
                            "phones": [],
                            "external_links": [],
                        }
                        return

                    s_host = (urlparse(social["url"]).hostname or "").lower().removeprefix("www.")
                    s_data = parse_html_once(s_html, s_url, s_host, "social", social["platform"], s_status)
                    is_wall = any(seg in s_url.lower() for seg in LOGIN_WALL_SEGMENTS)

                    for em in s_data["emails"]:
                        all_emails.setdefault(em["value"], em)
                    all_phones.extend(s_data["phones"])

                    s_emails = [e["value"] for e in s_data["emails"]]
                    s_phones = [p["normalized"] for p in s_data["phones"]]
                    ext_links = [l["url"] for l in s_data["links"] if l["type"] == "external"][:12]
                    results[idx] = {
                        **social,
                        "status": "restricted" if is_wall and not (s_emails or s_phones) else "extracted",
                        "status_note": (
                            "Platform redirected to a login wall; limited public metadata captured."
                            if is_wall
                            else f"Read via Fast HTTP ({len(s_emails)} email, {len(s_phones)} phone, {len(ext_links)} links)."
                        ),
                        "display_name": s_data["title"] or None,
                        "bio": s_data["description"] or None,
                        "emails": s_emails,
                        "phones": s_phones,
                        "external_links": ext_links,
                    }
                except Exception:
                    results[idx] = {
                        **social,
                        "status": "error",
                        "status_note": "Could not fetch social profile metadata.",
                        "display_name": None,
                        "bio": None,
                        "emails": [],
                        "phones": [],
                        "external_links": [],
                    }

        await asyncio.gather(*(_run(i, s) for i, s in enumerate(social_list)))
        return [r for r in results if r is not None]

    async def _navigate_and_extract(
        self,
        context: BrowserContext,
        url: str,
        base_host: str,
        *,
        context_label: str = "website",
        platform: Optional[str] = None,
        timeout_ms: int = 14000,
    ) -> Tuple[str, int, Dict[str, Any]]:
        page: Page = await context.new_page()
        page.set_default_timeout(timeout_ms)
        try:
            resp = await page.goto(url, wait_until="domcontentloaded", timeout=timeout_ms)
            await validate_public_url(page.url, allow_bare_domain=False)

            # Adaptive wait: give SPAs just enough time to hydrate without fixed multi-second delays.
            text_len = await page.evaluate("() => (document.body?.textContent || '').trim().length")
            if text_len < 200:
                try:
                    await page.wait_for_load_state("networkidle", timeout=2200)
                except Exception:
                    pass
                try:
                    await page.wait_for_function(
                        "() => (document.body?.textContent || '').trim().length > 140",
                        timeout=1400,
                    )
                except Exception:
                    pass
            else:
                await page.wait_for_timeout(200)

            # Fast two-step scroll to trigger lazy-loaded footers and dynamic contact sections.
            try:
                await page.evaluate("() => window.scrollTo(0, document.body.scrollHeight * 0.5)")
                await page.wait_for_timeout(120)
                await page.evaluate("() => window.scrollTo(0, document.body.scrollHeight)")
                await page.wait_for_timeout(220)
            except Exception:
                pass

            await validate_public_url(page.url, allow_bare_domain=False)
            final_url = page.url
            status = resp.status if resp else 0
            dom = await page.evaluate(_DOM_EXTRACT_SCRIPT)

            # Merge accessible child iframes (up to 4) for embedded contact widgets.
            extra_text: List[str] = [dom["visibleText"]]
            anchors = list(dom["anchors"])
            cf_hex = list(dom["cfHex"])
            attr_emails = list(dom["attrEmails"])
            attr_phones = list(dom["attrPhones"])
            json_blocks = list(dom["jsonBlocks"])

            for frame in page.frames[1:5]:
                try:
                    if not frame.url.startswith(("http://", "https://")):
                        continue
                    f_dom = await frame.evaluate(_DOM_EXTRACT_SCRIPT)
                    extra_text.append(f_dom["visibleText"])
                    anchors.extend(f_dom["anchors"][:60])
                    cf_hex.extend(f_dom["cfHex"])
                    attr_emails.extend(f_dom["attrEmails"])
                    attr_phones.extend(f_dom["attrPhones"])
                    json_blocks.extend(f_dom["jsonBlocks"])
                except Exception:
                    continue

            extracted = extract_contacts_from_signals(
                page_url=final_url,
                base_host=base_host,
                title=dom["title"],
                description=dom["description"],
                visible_text=" ".join(extra_text),
                anchors=anchors,
                cf_hex_values=cf_hex,
                attr_emails=attr_emails,
                attr_phones=attr_phones,
                json_blocks=json_blocks,
                context_label=context_label,
                platform=platform,
            )
            return final_url, status, extracted
        finally:
            try:
                await page.close()
            except Exception:
                pass

    async def _scrape_playwright(
        self,
        target_url: str,
        base_host: str,
        *,
        crawl_subpages: bool,
        max_pages: int,
        scrape_socials: bool,
        max_socials: int,
    ) -> Dict[str, Any]:
        warnings: List[str] = []
        pages: List[Dict[str, Any]] = []
        all_emails: Dict[str, Dict[str, Any]] = {}
        all_phones: List[Dict[str, Any]] = []
        all_links: Dict[str, Dict[str, Any]] = {}
        discovered_socials: Dict[str, Dict[str, str]] = {}

        def merge(data: Dict[str, Any]) -> None:
            for em in data["emails"]:
                all_emails.setdefault(em["value"], em)
            all_phones.extend(data["phones"])
            for lk in data["links"]:
                if lk["url"] not in all_links and len(all_links) < 250:
                    all_links[lk["url"]] = lk
            for sc in data["socials"]:
                key = sc["url"].lower()
                if key not in discovered_socials and len(discovered_socials) < MAX_SOCIALS_DISCOVERED:
                    discovered_socials[key] = sc

        site_title = base_host
        site_description = ""
        home_url = target_url
        social_results: List[Dict[str, Any]] = []

        async with self.pool.acquire_context() as context:
            home_url, home_status, home_data = await self._navigate_and_extract(
                context, target_url, base_host, context_label="website", timeout_ms=14000
            )
            site_title = home_data["title"] or base_host
            site_description = home_data["description"]
            merge(home_data)
            pages.append(
                {
                    "url": home_url,
                    "title": site_title,
                    "status": home_status,
                    "ok": 200 <= home_status < 400,
                    "error": None if home_status < 400 else f"HTTP {home_status}",
                    "emails_found": len(home_data["emails"]),
                    "phones_found": len(home_data["phones"]),
                    "links_found": len(home_data["links"]),
                }
            )
            if home_status >= 400:
                warnings.append(f"Homepage returned HTTP {home_status} inside headless Chromium.")

            # Parallel subpage crawl using bounded tabs inside the same isolated context.
            if crawl_subpages and max_pages > 1:
                candidates = discover_contact_subpages(list(all_links.values()), home_url, max_pages - 1)
                if not candidates:
                    candidates = build_common_contact_fallbacks(home_url, min(2, max_pages - 1))

                tab_sem = asyncio.Semaphore(4)

                async def _visit_sub(sub_url: str) -> None:
                    async with tab_sem:
                        try:
                            await validate_public_url(sub_url, allow_bare_domain=False)
                            s_url, s_status, s_data = await self._navigate_and_extract(
                                context, sub_url, base_host, context_label="website", timeout_ms=10000
                            )
                            if s_status >= 400 and not s_data["emails"] and not s_data["phones"]:
                                return
                            merge(s_data)
                            pages.append(
                                {
                                    "url": s_url,
                                    "title": s_data["title"] or urlparse(s_url).path or s_url,
                                    "status": s_status,
                                    "ok": 200 <= s_status < 400,
                                    "error": None if s_status < 400 else f"HTTP {s_status}",
                                    "emails_found": len(s_data["emails"]),
                                    "phones_found": len(s_data["phones"]),
                                    "links_found": len(s_data["links"]),
                                }
                            )
                        except Exception:
                            pass

                await asyncio.gather(*(_visit_sub(u) for u in candidates))

            # Parallel social profile rendering (bounded to 3 concurrent tabs).
            social_list = list(discovered_socials.values())
            ordered_socials: List[Optional[Dict[str, Any]]] = [None] * len(social_list)
            social_sem = asyncio.Semaphore(3)

            async def _visit_social(idx: int, social: Dict[str, str]) -> None:
                if not scrape_socials or idx >= max_socials:
                    ordered_socials[idx] = {
                        **social,
                        "status": "skipped",
                        "status_note": "Skipped due to scan settings or max_socials limit.",
                        "display_name": None,
                        "bio": None,
                        "emails": [],
                        "phones": [],
                        "external_links": [],
                    }
                    return

                if social["platform"] == "whatsapp":
                    wa_phone = social["handle"] if social["handle"].startswith("+") else ""
                    if wa_phone:
                        all_phones.append(
                            {
                                "raw": wa_phone,
                                "normalized": wa_phone,
                                "source_url": social["url"],
                                "method": "whatsapp",
                                "context": "social",
                                "platform": "whatsapp",
                            }
                        )
                    ordered_socials[idx] = {
                        **social,
                        "status": "extracted",
                        "status_note": "WhatsApp number decoded directly from link.",
                        "display_name": f"WhatsApp ({social['handle']})",
                        "bio": None,
                        "emails": [],
                        "phones": [wa_phone] if wa_phone else [],
                        "external_links": [],
                    }
                    return

                async with social_sem:
                    try:
                        await validate_public_url(social["url"], allow_bare_domain=False)
                        s_host = (urlparse(social["url"]).hostname or "").lower().removeprefix("www.")
                        final_url, _, s_data = await self._navigate_and_extract(
                            context,
                            social["url"],
                            s_host,
                            context_label="social",
                            platform=social["platform"],
                            timeout_ms=10000,
                        )
                        is_wall = any(seg in final_url.lower() for seg in LOGIN_WALL_SEGMENTS)
                        for em in s_data["emails"]:
                            all_emails.setdefault(em["value"], em)
                        all_phones.extend(s_data["phones"])

                        s_emails = [e["value"] for e in s_data["emails"]]
                        s_phones = [p["normalized"] for p in s_data["phones"]]
                        ext_links = [l["url"] for l in s_data["links"] if l["type"] == "external"][:12]
                        ordered_socials[idx] = {
                            **social,
                            "status": "restricted" if is_wall and not (s_emails or s_phones) else "extracted",
                            "status_note": (
                                "Platform redirected to a login wall; limited public metadata captured."
                                if is_wall
                                else f"Rendered with Playwright ({len(s_emails)} email, {len(s_phones)} phone, {len(ext_links)} links)."
                            ),
                            "display_name": s_data["title"] or None,
                            "bio": s_data["description"] or None,
                            "emails": s_emails,
                            "phones": s_phones,
                            "external_links": ext_links,
                        }
                    except Exception:
                        ordered_socials[idx] = {
                            **social,
                            "status": "error",
                            "status_note": "Could not render social profile.",
                            "display_name": None,
                            "bio": None,
                            "emails": [],
                            "phones": [],
                            "external_links": [],
                        }

            await asyncio.gather(*(_visit_social(i, s) for i, s in enumerate(social_list)))
            social_results = [r for r in ordered_socials if r is not None]

        deduped_phones = deduplicate_phones(all_phones)
        emails_list = list(all_emails.values())
        links_list = list(all_links.values())

        return {
            "target_url": home_url,
            "domain": base_host,
            "site_title": site_title,
            "site_description": site_description,
            "engine_used": "fastapi-playwright",
            "cached": False,
            "pages": pages,
            "emails": emails_list,
            "phones": deduped_phones,
            "links": links_list,
            "socials": social_results,
            "summary": build_summary(pages, emails_list, deduped_phones, links_list, social_results),
            "render_hint": {"likely_spa": False, "reasons": []},
            "warnings": warnings,
        }

    async def scrape(
        self,
        raw_url: str,
        *,
        crawl_subpages: bool = True,
        max_pages: int = 5,
        scrape_socials: bool = True,
        max_socials: int = 8,
        engine: EngineMode = "auto",
        force_refresh: bool = False,
    ) -> Dict[str, Any]:
        started = time.monotonic()
        target_url = await validate_public_url(raw_url)
        base_host = (urlparse(target_url).hostname or "").lower().removeprefix("www.")
        cache_key = (
            f"{target_url.rstrip('/').lower()}|{engine}|{int(crawl_subpages)}|"
            f"{max_pages}|{int(scrape_socials)}|{max_socials}"
        )

        if not force_refresh:
            cached = self._get_cache(cache_key)
            if cached is not None:
                return {**cached, "cached": True, "duration_ms": max(1, int((time.monotonic() - started) * 1000))}
            existing_task = self._in_flight.get(cache_key)
            if existing_task is not None:
                shared = await existing_task
                return {**shared, "cached": True, "duration_ms": max(1, int((time.monotonic() - started) * 1000))}

        async def _execute() -> Dict[str, Any]:
            if engine == "fast":
                data, _ = await self._scrape_fast_http(
                    target_url,
                    base_host,
                    crawl_subpages=crawl_subpages,
                    max_pages=max_pages,
                    scrape_socials=scrape_socials,
                    max_socials=max_socials,
                )
            elif engine == "browser":
                data = await self._scrape_playwright(
                    target_url,
                    base_host,
                    crawl_subpages=crawl_subpages,
                    max_pages=max_pages,
                    scrape_socials=scrape_socials,
                    max_socials=max_socials,
                )
            else:
                try:
                    fast_data, needs_browser = await self._scrape_fast_http(
                        target_url,
                        base_host,
                        crawl_subpages=crawl_subpages,
                        max_pages=max_pages,
                        scrape_socials=scrape_socials,
                        max_socials=max_socials,
                    )
                except UnsafeUrlError:
                    raise
                except Exception:
                    fast_data = None
                    needs_browser = True

                if needs_browser:
                    data = await self._scrape_playwright(
                        target_url,
                        base_host,
                        crawl_subpages=crawl_subpages,
                        max_pages=max_pages,
                        scrape_socials=scrape_socials,
                        max_socials=max_socials,
                    )
                    if fast_data and fast_data.get("render_hint", {}).get("reasons"):
                        data["render_hint"] = fast_data["render_hint"]
                else:
                    assert fast_data is not None
                    data = fast_data

            data["duration_ms"] = max(1, int((time.monotonic() - started) * 1000))
            self._set_cache(cache_key, data)
            return data

        task = asyncio.create_task(_execute())
        self._in_flight[cache_key] = task
        try:
            return await task
        finally:
            if self._in_flight.get(cache_key) is task:
                self._in_flight.pop(cache_key, None)

    async def scrape_batch_stream(
        self,
        raw_urls: List[str],
        *,
        crawl_subpages: bool = True,
        max_pages: int = 5,
        scrape_socials: bool = True,
        max_socials: int = 8,
        engine: EngineMode = "auto",
        concurrency: int = 4,
        force_refresh: bool = False,
    ) -> AsyncIterator[Dict[str, Any]]:
        started = time.monotonic()
        queue: asyncio.Queue[Optional[Dict[str, Any]]] = asyncio.Queue()
        sem = asyncio.Semaphore(max(1, min(concurrency, 6)))
        succeeded = 0
        failed = 0

        yield {
            "type": "start",
            "total": len(raw_urls),
            "urls": [{"index": i, "url": u} for i, u in enumerate(raw_urls)],
        }

        async def _worker(idx: int, url: str) -> None:
            nonlocal succeeded, failed
            async with sem:
                item_start = time.monotonic()
                await queue.put({"type": "progress", "index": idx, "url": url, "status": "scanning"})
                try:
                    result = await self.scrape(
                        url,
                        crawl_subpages=crawl_subpages,
                        max_pages=max_pages,
                        scrape_socials=scrape_socials,
                        max_socials=max_socials,
                        engine=engine,
                        force_refresh=force_refresh,
                    )
                    succeeded += 1
                    await queue.put(
                        {
                            "type": "item",
                            "index": idx,
                            "url": url,
                            "ok": True,
                            "status": "done",
                            "cached": bool(result.get("cached")),
                            "engine_used": result.get("engine_used"),
                            "duration_ms": max(1, int((time.monotonic() - item_start) * 1000)),
                            "result": result,
                        }
                    )
                except UnsafeUrlError as exc:
                    failed += 1
                    await queue.put(
                        {
                            "type": "item",
                            "index": idx,
                            "url": url,
                            "ok": False,
                            "status": "error",
                            "duration_ms": max(1, int((time.monotonic() - item_start) * 1000)),
                            "error": str(exc),
                        }
                    )
                except Exception:
                    failed += 1
                    await queue.put(
                        {
                            "type": "item",
                            "index": idx,
                            "url": url,
                            "ok": False,
                            "status": "error",
                            "duration_ms": max(1, int((time.monotonic() - item_start) * 1000)),
                            "error": "Failed to reach or render the target website.",
                        }
                    )

        async def _coordinator() -> None:
            await asyncio.gather(*(_worker(i, u) for i, u in enumerate(raw_urls)))
            await queue.put(None)

        coord_task = asyncio.create_task(_coordinator())
        try:
            while True:
                event = await queue.get()
                if event is None:
                    break
                yield event
        finally:
            if not coord_task.done():
                coord_task.cancel()

        yield {
            "type": "done",
            "total": len(raw_urls),
            "succeeded": succeeded,
            "failed": failed,
            "total_duration_ms": max(1, int((time.monotonic() - started) * 1000)),
        }
