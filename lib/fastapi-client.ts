import crypto from 'node:crypto';
import type {
  CrawledPageInfo,
  EmailRecord,
  EmailSourceMethod,
  PhoneRecord,
  PhoneSourceMethod,
  RenderMode,
  ScrapeEngineUsed,
  ScrapeOptions,
  ScrapeResult,
  SocialPlatform,
  SocialProfileRecord,
  SocialScrapeStatus,
  WebsiteLinkRecord,
} from './types';
import { UnsafeUrlError } from './url-safety';

const CIRCUIT_COOLDOWN_MS = 30_000;
let circuitOpenUntil = 0;

export class FastApiUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FastApiUnavailableError';
  }
}

export interface FastApiConfig {
  baseUrl: string;
  apiKey?: string;
}

export function getFastApiConfig(env: NodeJS.ProcessEnv = process.env): FastApiConfig | null {
  const raw = env.FASTAPI_SCRAPER_URL?.trim();
  if (!raw) return null;
  const unquoted =
    (raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))
      ? raw.slice(1, -1).trim()
      : raw;
  if (!unquoted) return null;

  try {
    const parsed = new URL(unquoted);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
      return null;
    }
    const baseUrl = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
    const rawKey = env.FASTAPI_API_KEY?.trim();
    const apiKey = rawKey ? rawKey.replace(/^["']|["']$/g, '').trim() : undefined;
    return { baseUrl, apiKey: apiKey || undefined };
  } catch {
    return null;
  }
}

export function isFastApiConfigured(): boolean {
  return getFastApiConfig() !== null;
}

export function isFastApiCircuitOpen(now = Date.now()): boolean {
  return now < circuitOpenUntil;
}

export function resetFastApiCircuit(): void {
  circuitOpenUntil = 0;
}

function tripFastApiCircuit(): void {
  circuitOpenUntil = Date.now() + CIRCUIT_COOLDOWN_MS;
}

export interface FastApiHealthStatus {
  configured: boolean;
  healthy: boolean;
  browserReady: boolean;
}

export async function checkFastApiHealth(timeoutMs = 2200): Promise<FastApiHealthStatus> {
  const config = getFastApiConfig();
  if (!config) {
    return { configured: false, healthy: false, browserReady: false };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${config.baseUrl}/health`, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) {
      return { configured: true, healthy: false, browserReady: false };
    }
    const payload = (await res.json().catch(() => null)) as {
      status?: unknown;
      browser_ready?: unknown;
      auth_enabled?: unknown;
    } | null;
    const healthy = payload?.status === 'ok' && payload?.auth_enabled === true;
    if (healthy) resetFastApiCircuit();
    return {
      configured: true,
      healthy,
      browserReady: payload?.browser_ready === true,
    };
  } catch {
    return { configured: true, healthy: false, browserReady: false };
  } finally {
    clearTimeout(timer);
  }
}

interface RawFastApiEmail {
  value?: unknown;
  source_url?: unknown;
  method?: unknown;
  context?: unknown;
  platform?: unknown;
}

interface RawFastApiPhone {
  raw?: unknown;
  normalized?: unknown;
  source_url?: unknown;
  method?: unknown;
  context?: unknown;
  platform?: unknown;
}

interface RawFastApiLink {
  url?: unknown;
  text?: unknown;
  type?: unknown;
  source_url?: unknown;
}

interface RawFastApiSocial {
  platform?: unknown;
  platform_label?: unknown;
  url?: unknown;
  handle?: unknown;
  source_url?: unknown;
  status?: unknown;
  status_note?: unknown;
  display_name?: unknown;
  bio?: unknown;
  emails?: unknown;
  phones?: unknown;
  external_links?: unknown;
}

interface RawFastApiPage {
  url?: unknown;
  title?: unknown;
  status?: unknown;
  ok?: unknown;
  error?: unknown;
  emails_found?: unknown;
  phones_found?: unknown;
  links_found?: unknown;
}

export interface RawFastApiResponse {
  target_url?: unknown;
  domain?: unknown;
  site_title?: unknown;
  site_description?: unknown;
  engine_used?: unknown;
  cached?: unknown;
  duration_ms?: unknown;
  pages?: RawFastApiPage[];
  emails?: RawFastApiEmail[];
  phones?: RawFastApiPhone[];
  links?: RawFastApiLink[];
  socials?: RawFastApiSocial[];
  render_hint?: { likely_spa?: unknown; reasons?: unknown };
  warnings?: unknown[];
}

export function mapFastApiResponseToScrapeResult(
  raw: RawFastApiResponse,
  options: ScrapeOptions,
  fallbackDurationMs = 0
): ScrapeResult {
  const targetUrl = typeof raw.target_url === 'string' ? raw.target_url : '';
  const domain = typeof raw.domain === 'string' ? raw.domain : '';
  const siteTitle = typeof raw.site_title === 'string' && raw.site_title ? raw.site_title : domain;
  const siteDescription = typeof raw.site_description === 'string' ? raw.site_description : '';
  const engineUsed: ScrapeEngineUsed =
    raw.engine_used === 'fastapi-playwright' ? 'fastapi-playwright' : 'fastapi-http';

  const pages: CrawledPageInfo[] = Array.isArray(raw.pages)
    ? raw.pages.map((p) => {
        const status = typeof p.status === 'number' ? p.status : 0;
        return {
          url: typeof p.url === 'string' ? p.url : targetUrl,
          title: typeof p.title === 'string' ? p.title : domain,
          status,
          ok: typeof p.ok === 'boolean' ? p.ok : status >= 200 && status < 400,
          error: typeof p.error === 'string' ? p.error : undefined,
          emailsFound: typeof p.emails_found === 'number' ? p.emails_found : 0,
          phonesFound: typeof p.phones_found === 'number' ? p.phones_found : 0,
          linksFound: typeof p.links_found === 'number' ? p.links_found : 0,
        };
      })
    : [];

  const emails: EmailRecord[] = Array.isArray(raw.emails)
    ? raw.emails
        .filter((e) => typeof e.value === 'string' && e.value.length > 0)
        .map((e) => ({
          value: String(e.value),
          sourceUrl: typeof e.source_url === 'string' ? e.source_url : targetUrl,
          method: (typeof e.method === 'string' ? e.method : 'text') as EmailSourceMethod,
          context: e.context === 'social' ? 'social' : 'website',
          platform: typeof e.platform === 'string' ? (e.platform as SocialPlatform) : undefined,
        }))
    : [];

  const phones: PhoneRecord[] = Array.isArray(raw.phones)
    ? raw.phones
        .filter((p) => typeof p.normalized === 'string' && p.normalized.length > 0)
        .map((p) => ({
          raw: typeof p.raw === 'string' ? p.raw : String(p.normalized),
          normalized: String(p.normalized),
          sourceUrl: typeof p.source_url === 'string' ? p.source_url : targetUrl,
          method: (typeof p.method === 'string' ? p.method : 'text') as PhoneSourceMethod,
          context: p.context === 'social' ? 'social' : 'website',
          platform: typeof p.platform === 'string' ? (p.platform as SocialPlatform) : undefined,
        }))
    : [];

  const links: WebsiteLinkRecord[] = Array.isArray(raw.links)
    ? raw.links
        .filter((l) => typeof l.url === 'string' && l.url.length > 0)
        .slice(0, 250)
        .map((l) => ({
          url: String(l.url),
          text: typeof l.text === 'string' ? l.text : String(l.url),
          type: l.type === 'external' ? 'external' : 'internal',
          sourceUrl: typeof l.source_url === 'string' ? l.source_url : targetUrl,
        }))
    : [];

  const socials: SocialProfileRecord[] = Array.isArray(raw.socials)
    ? raw.socials
        .filter((s) => typeof s.url === 'string' && typeof s.platform === 'string')
        .map((s) => ({
          platform: s.platform as SocialPlatform,
          platformLabel: typeof s.platform_label === 'string' ? s.platform_label : String(s.platform),
          url: String(s.url),
          handle: typeof s.handle === 'string' ? s.handle : '',
          sourceUrl: typeof s.source_url === 'string' ? s.source_url : targetUrl,
          status: (typeof s.status === 'string' ? s.status : 'extracted') as SocialScrapeStatus,
          statusNote: typeof s.status_note === 'string' ? s.status_note : '',
          displayName: typeof s.display_name === 'string' ? s.display_name : undefined,
          bio: typeof s.bio === 'string' ? s.bio : undefined,
          emails: Array.isArray(s.emails) ? s.emails.filter((v): v is string => typeof v === 'string') : [],
          phones: Array.isArray(s.phones) ? s.phones.filter((v): v is string => typeof v === 'string') : [],
          externalLinks: Array.isArray(s.external_links)
            ? s.external_links.filter((v): v is string => typeof v === 'string')
            : [],
        }))
    : [];

  const websiteEmails = emails.filter((e) => e.context === 'website').length;
  const websitePhones = phones.filter((p) => p.context === 'website').length;
  const internalLinks = links.filter((l) => l.type === 'internal').length;
  const socialsExtracted = socials.filter((s) => s.status === 'extracted').length;
  const socialsRestricted = socials.filter((s) => s.status === 'restricted').length;

  const warnings = Array.isArray(raw.warnings)
    ? raw.warnings.filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
    : [];

  const reasons = Array.isArray(raw.render_hint?.reasons)
    ? raw.render_hint.reasons.filter((r): r is string => typeof r === 'string')
    : [];

  return {
    id: crypto.randomUUID(),
    targetUrl,
    domain,
    siteTitle,
    siteDescription,
    scrapedAt: new Date().toISOString(),
    durationMs:
      typeof raw.duration_ms === 'number' && raw.duration_ms > 0
        ? Math.round(raw.duration_ms)
        : Math.max(1, Math.round(fallbackDurationMs)),
    cached: raw.cached === true,
    engineUsed,
    renderHint: {
      likelySpa: raw.render_hint?.likely_spa === true,
      reasons,
    },
    options,
    pages,
    emails,
    phones,
    links,
    socials,
    summary: {
      pagesCrawled: pages.length,
      totalEmails: emails.length,
      websiteEmails,
      socialEmails: emails.length - websiteEmails,
      totalPhones: phones.length,
      websitePhones,
      socialPhones: phones.length - websitePhones,
      internalLinks,
      externalLinks: links.length - internalLinks,
      socialProfiles: socials.length,
      socialsExtracted,
      socialsRestricted,
    },
    warnings,
  };
}

export async function scrapeViaFastApi(
  url: string,
  options: ScrapeOptions,
  engine: RenderMode = 'browser',
  timeoutMs = 28_000
): Promise<ScrapeResult> {
  const config = getFastApiConfig();
  if (!config) {
    throw new FastApiUnavailableError('FastAPI + Playwright service is not configured.');
  }
  if (isFastApiCircuitOpen()) {
    throw new FastApiUnavailableError('FastAPI + Playwright service is temporarily cooling down.');
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey) {
    headers['X-API-Key'] = config.apiKey;
  }

  try {
    const response = await fetch(`${config.baseUrl}/api/scrape`, {
      method: 'POST',
      headers,
      redirect: 'manual',
      signal: controller.signal,
      cache: 'no-store',
      body: JSON.stringify({
        url,
        crawl_subpages: options.crawlSubpages,
        max_pages: options.maxPages,
        scrape_socials: options.scrapeSocials,
        max_socials: 8,
        engine,
        force_refresh: Boolean(options.forceRefresh),
      }),
    });

    if (response.status >= 300 && response.status < 400) {
      tripFastApiCircuit();
      throw new FastApiUnavailableError(
        'FastAPI + Playwright service redirected the request. Use the direct HTTPS service URL.'
      );
    }

    if (response.status === 400) {
      const errBody = (await response.json().catch(() => ({}))) as { detail?: unknown };
      throw new UnsafeUrlError(
        typeof errBody.detail === 'string' ? errBody.detail : 'Target URL was rejected.'
      );
    }

    if (response.status === 401 || response.status === 403) {
      tripFastApiCircuit();
      throw new FastApiUnavailableError('FastAPI + Playwright service rejected the configured API key.');
    }

    if (response.status === 429) {
      throw new FastApiUnavailableError('FastAPI + Playwright service is temporarily rate-limited.');
    }

    if (!response.ok) {
      if (response.status >= 500) tripFastApiCircuit();
      throw new FastApiUnavailableError(`FastAPI + Playwright service returned HTTP ${response.status}.`);
    }

    const payload = (await response.json()) as RawFastApiResponse;
    return mapFastApiResponseToScrapeResult(payload, options, Date.now() - startedAt);
  } catch (err) {
    if (err instanceof UnsafeUrlError || err instanceof FastApiUnavailableError) {
      throw err;
    }
    tripFastApiCircuit();
    throw new FastApiUnavailableError(
      err instanceof Error && err.name === 'AbortError'
        ? 'FastAPI + Playwright service timed out.'
        : 'Could not reach the FastAPI + Playwright service.'
    );
  } finally {
    clearTimeout(timer);
  }
}
