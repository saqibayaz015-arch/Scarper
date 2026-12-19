import crypto from 'node:crypto';
import { mapWithConcurrency } from './batch-utils';
import {
  buildCommonContactFallbacks,
  deduplicatePhones,
  discoverContactSubpages,
  extractPageBundle,
  extractSocialProfileDetails,
} from './extractors';
import {
  FastApiUnavailableError,
  isFastApiCircuitOpen,
  isFastApiConfigured,
  scrapeViaFastApi,
} from './fastapi-client';
import type {
  CrawledPageInfo,
  EmailRecord,
  PhoneRecord,
  RenderMode,
  ScrapeOptions,
  ScrapeResult,
  SocialProfileRecord,
  WebsiteLinkRecord,
} from './types';
import { normalizeTargetUrl, safeFetchHtml, UnsafeUrlError } from './url-safety';

const RESULT_CACHE_TTL_MS = 5 * 60_000; // 5 minutes
const RESULT_CACHE_MAX = 150;
const SUBPAGE_CONCURRENCY = 5;
const SOCIAL_CONCURRENCY = 5;
const FAST_HTTP_DEADLINE_MS = 18_000;

const resultCache = new Map<string, { expiresAt: number; data: ScrapeResult }>();
const inFlightScrapes = new Map<string, Promise<ScrapeResult>>();

function makeCacheKey(targetUrl: string, options: ScrapeOptions): string {
  const mode = options.renderMode ?? 'auto';
  return `${targetUrl.replace(/\/+$/, '').toLowerCase()}|${mode}|${options.crawlSubpages ? 1 : 0}|${options.maxPages}|${options.scrapeSocials ? 1 : 0}`;
}

function getCachedResult(key: string): ScrapeResult | null {
  const entry = resultCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    resultCache.delete(key);
    return null;
  }
  resultCache.delete(key);
  resultCache.set(key, entry);
  return entry.data;
}

function setCachedResult(key: string, data: ScrapeResult): void {
  if (resultCache.size >= RESULT_CACHE_MAX) {
    const oldestKey = resultCache.keys().next().value;
    if (oldestKey) resultCache.delete(oldestKey);
  }
  resultCache.set(key, { expiresAt: Date.now() + RESULT_CACHE_TTL_MS, data });
}

function normalizeRenderMode(raw: unknown): RenderMode {
  if (raw === 'fast' || raw === 'browser' || raw === 'auto') return raw;
  return 'auto';
}

export function normalizeScrapeOptions(input: {
  crawlSubpages?: unknown;
  maxPages?: unknown;
  scrapeSocials?: unknown;
  forceRefresh?: unknown;
  renderMode?: unknown;
}): ScrapeOptions {
  const maxPagesRaw =
    typeof input.maxPages === 'number' && Number.isFinite(input.maxPages)
      ? Math.floor(input.maxPages)
      : 4;
  return {
    crawlSubpages: input.crawlSubpages !== false,
    maxPages: Math.max(1, Math.min(8, maxPagesRaw)),
    scrapeSocials: input.scrapeSocials !== false,
    forceRefresh: input.forceRefresh === true,
    renderMode: normalizeRenderMode(input.renderMode),
  };
}

export function shouldEscalateToBrowser(result: ScrapeResult): boolean {
  const home = result.pages[0];
  if (!home || !home.ok) {
    if (home && [403, 406, 429, 503, 520, 521, 522, 525].includes(home.status)) {
      return true;
    }
    if (result.summary.totalEmails === 0 && result.summary.totalPhones === 0) {
      return true;
    }
  }
  if (result.renderHint?.likelySpa) {
    return true;
  }
  if (
    result.summary.totalEmails === 0 &&
    result.summary.totalPhones === 0 &&
    result.summary.socialProfiles === 0 &&
    result.summary.internalLinks < 2
  ) {
    return true;
  }
  return false;
}

function mergePreferRicher(primary: ScrapeResult, secondary: ScrapeResult): ScrapeResult {
  const emailMap = new Map<string, EmailRecord>();
  for (const e of [...primary.emails, ...secondary.emails]) {
    if (!emailMap.has(e.value)) emailMap.set(e.value, e);
  }
  const phones = deduplicatePhones([...primary.phones, ...secondary.phones]);

  const linkMap = new Map<string, WebsiteLinkRecord>();
  for (const l of [...primary.links, ...secondary.links]) {
    if (!linkMap.has(l.url) && linkMap.size < 250) linkMap.set(l.url, l);
  }

  const socialMap = new Map<string, SocialProfileRecord>();
  for (const s of [...primary.socials, ...secondary.socials]) {
    const key = s.url.toLowerCase();
    const existing = socialMap.get(key);
    if (!existing || (existing.status !== 'extracted' && s.status === 'extracted')) {
      socialMap.set(key, s);
    }
  }

  const emails = Array.from(emailMap.values());
  const links = Array.from(linkMap.values());
  const socials = Array.from(socialMap.values());
  const websiteEmails = emails.filter((e) => e.context === 'website').length;
  const websitePhones = phones.filter((p) => p.context === 'website').length;
  const internalLinks = links.filter((l) => l.type === 'internal').length;

  return {
    ...primary,
    emails,
    phones,
    links,
    socials,
    summary: {
      pagesCrawled: primary.pages.length,
      totalEmails: emails.length,
      websiteEmails,
      socialEmails: emails.length - websiteEmails,
      totalPhones: phones.length,
      websitePhones,
      socialPhones: phones.length - websitePhones,
      internalLinks,
      externalLinks: links.length - internalLinks,
      socialProfiles: socials.length,
      socialsExtracted: socials.filter((s) => s.status === 'extracted').length,
      socialsRestricted: socials.filter((s) => s.status === 'restricted').length,
    },
  };
}

async function scrapeViaFastHttp(
  targetUrl: URL,
  options: ScrapeOptions,
  startedAt: number
): Promise<ScrapeResult> {
  const deadline = startedAt + FAST_HTTP_DEADLINE_MS;
  const remainingMs = (fallback: number) => Math.max(1200, Math.min(fallback, deadline - Date.now()));

  const baseHostname = targetUrl.hostname.replace(/^www\./i, '').toLowerCase();
  const warnings: string[] = [];

  const emailMap = new Map<string, EmailRecord>();
  const rawPhones: PhoneRecord[] = [];
  const linkMap = new Map<string, WebsiteLinkRecord>();
  const socialMap = new Map<
    string,
    Pick<SocialProfileRecord, 'platform' | 'platformLabel' | 'url' | 'handle' | 'sourceUrl'>
  >();
  const pages: CrawledPageInfo[] = [];

  let siteTitle = baseHostname;
  let siteDescription = '';
  let renderHint: { likelySpa: boolean; reasons: string[] } = { likelySpa: false, reasons: [] };

  const mergeEmails = (items: EmailRecord[]) => {
    for (const item of items) {
      if (!emailMap.has(item.value)) emailMap.set(item.value, item);
    }
  };
  const mergePhones = (items: PhoneRecord[]) => {
    for (const item of items) rawPhones.push(item);
  };
  const mergeLinks = (items: WebsiteLinkRecord[]) => {
    for (const item of items) {
      if (!linkMap.has(item.url) && linkMap.size < 250) linkMap.set(item.url, item);
    }
  };
  const mergeSocials = (
    items: Array<Pick<SocialProfileRecord, 'platform' | 'platformLabel' | 'url' | 'handle' | 'sourceUrl'>>
  ) => {
    for (const item of items) {
      const key = item.url.toLowerCase();
      if (!socialMap.has(key) && socialMap.size < 20) socialMap.set(key, item);
    }
  };

  // 1. Fetch homepage with tight timeout + 1 transient retry
  let homeRes = await safeFetchHtml(targetUrl.toString(), {
    timeoutMs: remainingMs(6000),
    retries: 1,
  });

  // Follow a single safe <meta http-equiv="refresh"> redirect if present without double-parsing unchanged HTML
  let cachedHomeBundle: ReturnType<typeof extractPageBundle> | null = null;
  if (homeRes.html) {
    const initialBundle = extractPageBundle(
      homeRes.html,
      homeRes.finalUrl,
      baseHostname,
      'website',
      undefined,
      homeRes.status
    );
    cachedHomeBundle = initialBundle;
    if (
      initialBundle.metaRefreshUrl &&
      initialBundle.metaRefreshUrl.replace(/\/+$/, '') !== homeRes.finalUrl.replace(/\/+$/, '')
    ) {
      try {
        const refreshed = await safeFetchHtml(initialBundle.metaRefreshUrl, {
          timeoutMs: remainingMs(4500),
          retries: 0,
        });
        if (refreshed.html) {
          homeRes = refreshed;
          cachedHomeBundle = null;
        }
      } catch {
        // ignore failed/blocked meta refresh hop
      }
    }
  }

  const homeFinalUrl = homeRes.finalUrl;

  if (!homeRes.html) {
    renderHint = { likelySpa: true, reasons: [`No HTML content returned (HTTP ${homeRes.status})`] };
    pages.push({
      url: homeFinalUrl,
      title: baseHostname,
      status: homeRes.status,
      ok: false,
      error: `No HTML content returned (HTTP ${homeRes.status}).`,
      emailsFound: 0,
      phonesFound: 0,
      linksFound: 0,
    });
    warnings.push(
      'The target website did not return readable HTML. It may require JavaScript rendering.'
    );
  } else {
    const homeBundle =
      cachedHomeBundle ??
      extractPageBundle(
        homeRes.html,
        homeFinalUrl,
        baseHostname,
        'website',
        undefined,
        homeRes.status
      );
    siteTitle = homeBundle.title || baseHostname;
    siteDescription = homeBundle.description;
    renderHint = homeBundle.renderHint;

    mergeEmails(homeBundle.emails);
    mergePhones(homeBundle.phones);
    mergeLinks(homeBundle.links);
    mergeSocials(homeBundle.socials);

    pages.push({
      url: homeFinalUrl,
      title: siteTitle,
      status: homeRes.status,
      ok: homeRes.status >= 200 && homeRes.status < 400,
      emailsFound: homeBundle.emails.length,
      phonesFound: homeBundle.phones.length,
      linksFound: homeBundle.links.length,
    });

    if (homeRes.status >= 400) {
      warnings.push(
        `Homepage responded with HTTP ${homeRes.status}. Some websites block plain HTTP requests.`
      );
    }
  }

  // If caller is in auto mode with FastAPI ready and homepage already looks like a JS shell/403, skip subpage work so escalation fires immediately.
  const canEscalateEarly =
    (options.renderMode ?? 'auto') === 'auto' &&
    isFastApiConfigured() &&
    !isFastApiCircuitOpen() &&
    (renderHint.likelySpa || (homeRes.status >= 400 && emailMap.size === 0 && rawPhones.length === 0));

  // 2. Crawl priority contact/about subpages in parallel (with common-path fallback when nav is JS-rendered)
  if (!canEscalateEarly && options.crawlSubpages && options.maxPages > 1 && Date.now() < deadline - 2000) {
    let subpages = discoverContactSubpages(
      Array.from(linkMap.values()),
      homeFinalUrl,
      options.maxPages - 1
    );
    const usedFallbackPaths = subpages.length === 0 && homeRes.status < 400;
    if (usedFallbackPaths) {
      subpages = buildCommonContactFallbacks(homeFinalUrl, Math.min(2, options.maxPages - 1));
    }

    const subOutcomes = await mapWithConcurrency(subpages, SUBPAGE_CONCURRENCY, async (subUrl) => {
      if (Date.now() >= deadline - 1000) {
        return { subUrl, ok: false as const, skipped: true as const };
      }
      try {
        const res = await safeFetchHtml(subUrl, {
          timeoutMs: remainingMs(usedFallbackPaths ? 3000 : 4000),
          retries: 0,
        });
        return { subUrl, ok: true as const, res };
      } catch (err) {
        return {
          subUrl,
          ok: false as const,
          skipped: false as const,
          error: err instanceof Error ? err.message : 'Request failed',
        };
      }
    });

    for (const outcome of subOutcomes) {
      if (!outcome.ok) {
        if (usedFallbackPaths || outcome.skipped) continue;
        pages.push({
          url: outcome.subUrl,
          title: new URL(outcome.subUrl).pathname,
          status: 0,
          ok: false,
          error: outcome.error,
          emailsFound: 0,
          phonesFound: 0,
          linksFound: 0,
        });
        continue;
      }

      const { res } = outcome;
      if (!res.html || (usedFallbackPaths && res.status >= 400)) {
        if (!usedFallbackPaths) {
          pages.push({
            url: res.finalUrl,
            title: new URL(res.finalUrl).pathname,
            status: res.status,
            ok: false,
            error: `No HTML content (HTTP ${res.status})`,
            emailsFound: 0,
            phonesFound: 0,
            linksFound: 0,
          });
        }
        continue;
      }

      const subBundle = extractPageBundle(
        res.html,
        res.finalUrl,
        baseHostname,
        'website',
        undefined,
        res.status
      );
      mergeEmails(subBundle.emails);
      mergePhones(subBundle.phones);
      mergeLinks(subBundle.links);
      mergeSocials(subBundle.socials);

      pages.push({
        url: res.finalUrl,
        title: subBundle.title || new URL(res.finalUrl).pathname,
        status: res.status,
        ok: res.status >= 200 && res.status < 400,
        emailsFound: subBundle.emails.length,
        phonesFound: subBundle.phones.length,
        linksFound: subBundle.links.length,
      });
    }
  }

  // 3. Best-effort social media enrichment with bounded concurrency
  const socialRecords: SocialProfileRecord[] = [];
  const discoveredSocials = Array.from(socialMap.values());

  if (!canEscalateEarly && discoveredSocials.length > 0) {
    if (!options.scrapeSocials) {
      for (const s of discoveredSocials) {
        socialRecords.push({
          ...s,
          status: 'skipped',
          statusNote: 'Social profile deep-scrape was disabled for this scan.',
          emails: [],
          phones: [],
          externalLinks: [],
        });
      }
    } else {
      const toFetch = discoveredSocials.slice(0, 8);
      const skipped = discoveredSocials.slice(8);

      const enriched = await mapWithConcurrency(toFetch, SOCIAL_CONCURRENCY, async (s) => {
        if (s.platform === 'whatsapp') {
          const waPhone = s.handle.startsWith('+') ? s.handle : '';
          if (waPhone) {
            mergePhones([
              {
                raw: waPhone,
                normalized: waPhone.replace(/[^\d+]/g, ''),
                sourceUrl: s.url,
                method: 'whatsapp',
                context: 'social',
                platform: 'whatsapp',
              },
            ]);
          }
          return {
            ...s,
            status: 'extracted' as const,
            statusNote: waPhone
              ? 'Direct WhatsApp phone number decoded from link.'
              : 'WhatsApp invite or chat link detected.',
            displayName: `${s.platformLabel} (${s.handle})`,
            emails: [],
            phones: waPhone ? [waPhone] : [],
            externalLinks: [],
          };
        }

        if (Date.now() >= deadline - 1000) {
          return {
            ...s,
            status: 'skipped' as const,
            statusNote: 'Skipped to keep scan response fast.',
            emails: [],
            phones: [],
            externalLinks: [],
          };
        }

        try {
          const res = await safeFetchHtml(s.url, {
            timeoutMs: remainingMs(3800),
            retries: 0,
            maxBytes: 1_000_000,
          });

          if (!res.html || res.status >= 400) {
            return {
              ...s,
              status: 'restricted' as const,
              statusNote:
                res.status === 401 || res.status === 403 || res.status === 999
                  ? `Blocked automated request (HTTP ${res.status}). Enable Playwright JS mode (FASTAPI_SCRAPER_URL) for browser rendering.`
                  : `Profile returned HTTP ${res.status || 'no response'}.`,
              emails: [],
              phones: [],
              externalLinks: [],
            };
          }

          const details = extractSocialProfileDetails(res.html, s.url, res.finalUrl, s.platform);

          for (const email of details.emails) {
            if (!emailMap.has(email)) {
              emailMap.set(email, {
                value: email,
                sourceUrl: s.url,
                method: 'meta',
                context: 'social',
                platform: s.platform,
              });
            }
          }

          for (const phone of details.phones) {
            mergePhones([
              {
                raw: phone,
                normalized: phone,
                sourceUrl: s.url,
                method: 'meta',
                context: 'social',
                platform: s.platform,
              },
            ]);
          }

          return { ...s, ...details };
        } catch (err) {
          return {
            ...s,
            status: 'error' as const,
            statusNote:
              err instanceof Error && err.name === 'AbortError'
                ? 'Timed out while loading social profile.'
                : 'Could not read social profile page.',
            emails: [],
            phones: [],
            externalLinks: [],
          };
        }
      });

      socialRecords.push(...enriched);

      for (const s of skipped) {
        socialRecords.push({
          ...s,
          status: 'skipped',
          statusNote: 'Limit reached (max 8 social profiles deep-scraped per run).',
          emails: [],
          phones: [],
          externalLinks: [],
        });
      }
    }
  }

  const emails = Array.from(emailMap.values());
  const phones = deduplicatePhones(rawPhones);
  const links = Array.from(linkMap.values());

  const websiteEmails = emails.filter((e) => e.context === 'website').length;
  const socialEmails = emails.length - websiteEmails;
  const websitePhones = phones.filter((p) => p.context === 'website').length;
  const socialPhones = phones.length - websitePhones;
  const internalLinks = links.filter((l) => l.type === 'internal').length;
  const externalLinks = links.length - internalLinks;
  const socialsExtracted = socialRecords.filter((s) => s.status === 'extracted').length;
  const socialsRestricted = socialRecords.filter((s) => s.status === 'restricted').length;

  if (socialsRestricted > 0) {
    warnings.push(
      `${socialsRestricted} social profile${socialsRestricted === 1 ? '' : 's'} restricted automated HTML access and may require sign-in to view full contact details.`
    );
  }

  return {
    id: crypto.randomUUID(),
    targetUrl: homeFinalUrl,
    domain: baseHostname,
    siteTitle,
    siteDescription,
    scrapedAt: new Date().toISOString(),
    durationMs: Math.max(1, Date.now() - startedAt),
    cached: false,
    engineUsed: 'http-fast',
    renderHint,
    options,
    pages,
    emails,
    phones,
    links,
    socials: socialRecords,
    summary: {
      pagesCrawled: pages.length,
      totalEmails: emails.length,
      websiteEmails,
      socialEmails,
      totalPhones: phones.length,
      websitePhones,
      socialPhones,
      internalLinks,
      externalLinks,
      socialProfiles: socialRecords.length,
      socialsExtracted,
      socialsRestricted,
    },
    warnings,
  };
}

export async function scrapeSingleWebsite(
  rawUrl: string,
  options: ScrapeOptions
): Promise<ScrapeResult> {
  const startedAt = Date.now();
  const targetUrl = normalizeTargetUrl(rawUrl);
  const mode: RenderMode = options.renderMode ?? 'auto';
  const normalizedOptions: ScrapeOptions = { ...options, renderMode: mode };
  const cacheKey = makeCacheKey(targetUrl.toString(), normalizedOptions);

  if (!normalizedOptions.forceRefresh) {
    const cached = getCachedResult(cacheKey);
    if (cached) {
      return {
        ...cached,
        id: crypto.randomUUID(),
        cached: true,
        durationMs: Math.max(1, Date.now() - startedAt),
      };
    }

    const activePromise = inFlightScrapes.get(cacheKey);
    if (activePromise) {
      const shared = await activePromise;
      return {
        ...shared,
        id: crypto.randomUUID(),
        cached: true,
        durationMs: Math.max(1, Date.now() - startedAt),
      };
    }
  }

  const runPromise = (async (): Promise<ScrapeResult> => {
    const fastApiReady = isFastApiConfigured() && !isFastApiCircuitOpen();

    // Explicit Playwright browser mode
    if (mode === 'browser') {
      if (isFastApiConfigured()) {
        try {
          const browserResult = await scrapeViaFastApi(targetUrl.toString(), normalizedOptions, 'browser');
          const finalized = { ...browserResult, durationMs: Math.max(1, Date.now() - startedAt) };
          setCachedResult(cacheKey, finalized);
          return finalized;
        } catch (err) {
          if (err instanceof UnsafeUrlError) throw err;
          const fallback = await scrapeViaFastHttp(targetUrl, normalizedOptions, startedAt);
          fallback.warnings.unshift(
            `${err instanceof FastApiUnavailableError ? err.message : 'Playwright service unavailable.'} Fell back to Fast HTTP.`
          );
          return fallback;
        }
      }

      const fallback = await scrapeViaFastHttp(targetUrl, normalizedOptions, startedAt);
      fallback.warnings.unshift(
        'Playwright JS mode requires FASTAPI_SCRAPER_URL to be configured in Settings → Secrets. Scanned with Fast HTTP instead.'
      );
      setCachedResult(cacheKey, fallback);
      return fallback;
    }

    // Explicit Fast HTTP mode
    if (mode === 'fast') {
      const fastResult = await scrapeViaFastHttp(targetUrl, normalizedOptions, startedAt);
      setCachedResult(cacheKey, fastResult);
      return fastResult;
    }

    // Auto mode: Fast HTTP first, auto-escalate to FastAPI Playwright for JS-rendered / blocked sites
    let fastResult: ScrapeResult | null = null;
    try {
      fastResult = await scrapeViaFastHttp(targetUrl, normalizedOptions, startedAt);
    } catch (err) {
      if (err instanceof UnsafeUrlError || !fastApiReady) {
        throw err;
      }
      // Network/TLS error on Fast HTTP: try FastAPI Playwright directly before giving up
      const browserResult = await scrapeViaFastApi(targetUrl.toString(), normalizedOptions, 'browser');
      const finalized = { ...browserResult, durationMs: Math.max(1, Date.now() - startedAt) };
      setCachedResult(cacheKey, finalized);
      return finalized;
    }

    if (shouldEscalateToBrowser(fastResult)) {
      if (fastApiReady) {
        try {
          const browserResult = await scrapeViaFastApi(targetUrl.toString(), normalizedOptions, 'browser');
          const merged = mergePreferRicher(browserResult, fastResult);
          merged.renderHint = fastResult.renderHint;
          merged.durationMs = Math.max(1, Date.now() - startedAt);
          setCachedResult(cacheKey, merged);
          return merged;
        } catch (err) {
          if (err instanceof UnsafeUrlError) throw err;
          fastResult.warnings.push(
            'This site looks JavaScript-rendered, and the FastAPI Playwright service could not be reached. Showing Fast HTTP results.'
          );
          return fastResult;
        }
      } else if (
        fastResult.renderHint?.likelySpa &&
        fastResult.summary.totalEmails === 0 &&
        fastResult.summary.totalPhones === 0
      ) {
        fastResult.warnings.push(
          'This website appears JavaScript-rendered. Connect the FastAPI + Playwright backend (FASTAPI_SCRAPER_URL) for full Chromium rendering.'
        );
      }
    }

    setCachedResult(cacheKey, fastResult);
    return fastResult;
  })();

  inFlightScrapes.set(cacheKey, runPromise);
  try {
    return await runPromise;
  } finally {
    if (inFlightScrapes.get(cacheKey) === runPromise) {
      inFlightScrapes.delete(cacheKey);
    }
  }
}

export function formatScrapeError(err: unknown): { message: string; status: number } {
  if (err instanceof UnsafeUrlError) {
    return { message: err.message, status: 400 };
  }
  if (err instanceof FastApiUnavailableError) {
    return { message: err.message, status: 502 };
  }
  if (err instanceof Error) {
    if (err.name === 'AbortError') {
      return { message: 'The website timed out while loading.', status: 422 };
    }
    return { message: err.message, status: 422 };
  }
  return { message: 'Failed to reach the target website.', status: 422 };
}
