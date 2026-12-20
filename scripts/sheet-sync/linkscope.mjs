// Client for the existing LinkScope Next.js endpoint POST /api/scrape.
// The endpoint persists results to Neon and confirms via X-DB-Saved.
import { withRetry } from './lib.mjs';

export class ScrapeError extends Error {
  constructor(message, kind, status) {
    super(message);
    this.name = 'ScrapeError';
    this.kind = kind;
    this.status = status;
  }
}

function retryAfterMsFrom(res) {
  const sec = Number(res.headers.get('retry-after'));
  return Number.isFinite(sec) && sec > 0 ? Math.min(sec, 65) * 1000 : undefined;
}

export async function scrapeUrl(baseUrl, url, cfg, deps = {}) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/api/scrape`;
  return withRetry(async () => {
    let res;
    try {
      res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          url, crawlSubpages: cfg.crawlSubpages, maxPages: cfg.maxPages,
          scrapeSocials: true, forceRefresh: true, renderMode: 'auto',
        }),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
    } catch (err) {
      const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      const e = new ScrapeError(
        timedOut ? `LinkScope request timed out after ${cfg.timeoutMs}ms` : `Network error: ${err?.message ?? err}`,
        'transient'
      );
      e.retryable = true;
      throw e;
    }

    if (res.status === 200) {
      let data;
      try { data = await res.json(); }
      catch {
        const e = new ScrapeError('LinkScope returned an unreadable response', 'transient', 200);
        e.retryable = true;
        throw e;
      }
      if (!data || typeof data.id !== 'string' || !data.id) {
        throw new ScrapeError('LinkScope response did not contain a report id', 'transient', 200);
      }
      if (res.headers.get('x-db-saved') !== '1') {
        throw new ScrapeError('Scrape succeeded but result was NOT saved to Neon (X-DB-Saved != 1). Check DATABASE_URL on Vercel.', 'transient', 200);
      }
      return data;
    }

    let message = `HTTP ${res.status}`;
    try { const body = await res.json(); if (body?.error) message = String(body.error); } catch {}
    if (res.status === 429 || res.status === 408 || res.status >= 500) {
      const e = new ScrapeError(message, 'transient', res.status);
      e.retryable = true;
      e.retryAfterMs = retryAfterMsFrom(res);
      throw e;
    }
    throw new ScrapeError(message, 'permanent', res.status);
  }, {
    retries: cfg.retries,
    baseDelayMs: cfg.retryBaseDelayMs,
    shouldRetry: (err) => err?.retryable === true,
    sleepFn: deps.sleepFn,
    onRetry: (err, attempt, delay) => deps.log?.(`  retry ${attempt} for ${url} in ${delay}ms: ${err.message}`),
  });
}
