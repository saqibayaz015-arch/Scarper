'use client';

import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Play,
  ShieldCheck,
} from 'lucide-react';
import { downloadTextFile } from '@/lib/client-utils';
import { OPENAPI_SPEC } from '@/lib/openapi-spec';

type HttpMethod = 'GET' | 'POST' | 'DELETE';

interface EndpointParam {
  name: string;
  location: 'body' | 'query' | 'path';
  type: string;
  required: boolean;
  defaultValue?: string;
  description: string;
}

interface EndpointHeader {
  name: string;
  description: string;
}

interface EndpointStatus {
  code: number;
  description: string;
}

interface EndpointDoc {
  id: string;
  group: 'Scraping' | 'History' | 'Health' | 'Specification';
  method: HttpMethod;
  path: string;
  tryPath?: string;
  summary: string;
  description: string;
  meta: string;
  params: EndpointParam[];
  responseHeaders: EndpointHeader[];
  statuses: EndpointStatus[];
  defaultBody?: string;
  defaultPathParam?: string;
  requiresConfirm?: boolean;
  curlExample: (origin: string) => string;
  jsExample: (origin: string) => string;
  sampleResponse: string;
}

const ENDPOINTS: EndpointDoc[] = [
  {
    id: 'scrape-single',
    group: 'Scraping',
    method: 'POST',
    path: '/api/scrape',
    tryPath: '/api/scrape',
    summary: 'Scrape a single website',
    description:
      'Runs a 2-tier hybrid pipeline: starts with single-pass Fast HTTP extraction (mailto, JSON-LD, __NEXT_DATA__, __NUXT_DATA__, microdata, obfuscated, and Cloudflare-encoded emails, phone/WhatsApp links, internal/external links, and 13 social platforms) and automatically escalates JS-rendered or challenge-blocked sites to the FastAPI + Playwright Chromium service when FASTAPI_SCRAPER_URL is configured. Deduplicates concurrent in-flight scans, caches results for 5 minutes (LRU max 150), and saves fresh runs to Neon PostgreSQL when configured.',
    meta: '25 req / min per IP · 5 min LRU cache · 45s timeout',
    params: [
      {
        name: 'url',
        location: 'body',
        type: 'string',
        required: true,
        description: 'Public HTTP or HTTPS website URL (ports 80/443 only).',
      },
      {
        name: 'renderMode',
        location: 'body',
        type: '"auto" | "fast" | "browser"',
        required: false,
        defaultValue: '"auto"',
        description:
          'auto uses Fast HTTP first and escalates JS-rendered sites to Playwright when connected; fast stays HTTP-only; browser requests Playwright Chromium directly (falls back to Fast HTTP with a warning if unavailable).',
      },
      {
        name: 'crawlSubpages',
        location: 'body',
        type: 'boolean',
        required: false,
        defaultValue: 'true',
        description: 'Follow high-priority contact, about, and support links.',
      },
      {
        name: 'maxPages',
        location: 'body',
        type: 'integer',
        required: false,
        defaultValue: '4',
        description: 'Total pages to scan per site (clamped between 1 and 8).',
      },
      {
        name: 'scrapeSocials',
        location: 'body',
        type: 'boolean',
        required: false,
        defaultValue: 'true',
        description: 'Fetch public profile metadata across 13 supported social platforms.',
      },
      {
        name: 'forceRefresh',
        location: 'body',
        type: 'boolean',
        required: false,
        defaultValue: 'false',
        description: 'Bypass the 5-minute in-memory cache and run a fresh crawl.',
      },
    ],
    responseHeaders: [
      { name: 'X-Engine', description: 'Engine that served the scan: http-fast, fastapi-http, or fastapi-playwright.' },
      { name: 'X-Cache', description: 'HIT when served from the 5-minute cache or coalesced in-flight, otherwise MISS.' },
      { name: 'X-DB-Saved', description: '1 when newly saved to Neon PostgreSQL, otherwise 0.' },
      { name: 'Retry-After', description: 'Seconds to wait when HTTP 429 is returned.' },
    ],
    statuses: [
      { code: 200, description: 'Scrape completed and structured ScrapeResult JSON returned.' },
      { code: 400, description: 'Invalid JSON, missing URL, or blocked private/local address.' },
      { code: 422, description: 'DNS resolution failed, timeout reached, or remote site unreachable.' },
      { code: 429, description: 'Rate limit exceeded (25 requests per minute per IP).' },
    ],
    defaultBody: JSON.stringify(
      {
        url: 'https://example.com',
        renderMode: 'auto',
        crawlSubpages: true,
        maxPages: 4,
        scrapeSocials: true,
        forceRefresh: false,
      },
      null,
      2
    ),
    curlExample: (origin) => `curl -X POST "${origin}/api/scrape" \\
  -H "Content-Type: application/json" \\
  -d '{
    "url": "https://example.com",
    "renderMode": "auto",
    "crawlSubpages": true,
    "maxPages": 4,
    "scrapeSocials": true,
    "forceRefresh": false
  }'`,
    jsExample: (origin) => `const res = await fetch("${origin}/api/scrape", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    url: "https://example.com",
    renderMode: "auto",
    crawlSubpages: true,
    maxPages: 4,
    scrapeSocials: true,
    forceRefresh: false,
  }),
});

const data = await res.json();
console.log(res.headers.get("X-Engine"), res.headers.get("X-Cache"), data.summary);`,
    sampleResponse: `{
  "id": "5b7c8e12-4d3a-4c9a-9f1b-123456789abc",
  "targetUrl": "https://example.com/",
  "domain": "example.com",
  "siteTitle": "Example Domain",
  "siteDescription": "",
  "scrapedAt": "2026-04-12T10:15:30.000Z",
  "durationMs": 412,
  "cached": false,
  "engineUsed": "http-fast",
  "emails": [],
  "phones": [],
  "socials": [],
  "links": [
    {
      "url": "https://www.iana.org/domains/example",
      "text": "More information...",
      "type": "external",
      "sourceUrl": "https://example.com/"
    }
  ],
  "summary": {
    "pagesCrawled": 1,
    "totalEmails": 0,
    "websiteEmails": 0,
    "socialEmails": 0,
    "totalPhones": 0,
    "websitePhones": 0,
    "socialPhones": 0,
    "internalLinks": 0,
    "externalLinks": 1,
    "socialProfiles": 0,
    "socialsExtracted": 0,
    "socialsRestricted": 0
  },
  "warnings": []
}`,
  },
  {
    id: 'scrape-batch',
    group: 'Scraping',
    method: 'POST',
    path: '/api/scrape/batch',
    tryPath: '/api/scrape/batch?stream=false',
    summary: 'Scrape multiple websites (up to 10)',
    description:
      'Processes up to 10 unique websites with bounded concurrency of 4 and per-site error isolation. By default streams newline-delimited JSON (NDJSON) events: start, progress, item, and done. Pass ?stream=false to wait and receive a single aggregated JSON response.',
    meta: '10 req / min per IP · Max 10 URLs · Concurrency 4 · 60s timeout',
    params: [
      {
        name: 'stream',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'true (NDJSON)',
        description: 'Pass stream=false to receive one combined JSON object instead of NDJSON.',
      },
      {
        name: 'urls',
        location: 'body',
        type: 'string[] | string',
        required: true,
        description: 'Array of URLs or a newline/comma-separated string (deduplicated, max 10).',
      },
      {
        name: 'renderMode',
        location: 'body',
        type: '"auto" | "fast" | "browser"',
        required: false,
        defaultValue: '"auto"',
        description: 'Engine routing applied to every website in the batch.',
      },
      {
        name: 'crawlSubpages',
        location: 'body',
        type: 'boolean',
        required: false,
        defaultValue: 'true',
        description: 'Follow high-priority contact/about subpages on each website.',
      },
      {
        name: 'maxPages',
        location: 'body',
        type: 'integer',
        required: false,
        defaultValue: '4',
        description: 'Maximum pages crawled per website (1–8).',
      },
      {
        name: 'scrapeSocials',
        location: 'body',
        type: 'boolean',
        required: false,
        defaultValue: 'true',
        description: 'Extract public metadata from discovered social links.',
      },
      {
        name: 'forceRefresh',
        location: 'body',
        type: 'boolean',
        required: false,
        defaultValue: 'false',
        description: 'Bypass cache for every URL in the batch.',
      },
    ],
    responseHeaders: [
      { name: 'Content-Type', description: 'application/x-ndjson by default, or application/json with ?stream=false.' },
      { name: 'Cache-Control', description: 'no-cache, no-transform on streaming responses.' },
    ],
    statuses: [
      { code: 200, description: 'NDJSON stream or aggregated batch JSON returned (per-site failures isolate cleanly).' },
      { code: 400, description: 'Invalid JSON or no usable URLs supplied.' },
      { code: 429, description: 'Rate limit exceeded (10 batch requests per minute per IP).' },
    ],
    defaultBody: JSON.stringify(
      {
        urls: ['https://example.com'],
        renderMode: 'auto',
        crawlSubpages: true,
        maxPages: 2,
        scrapeSocials: true,
        forceRefresh: false,
      },
      null,
      2
    ),
    curlExample: (origin) => `# Single JSON response
curl -X POST "${origin}/api/scrape/batch?stream=false" \\
  -H "Content-Type: application/json" \\
  -d '{ "urls": ["https://example.com", "https://iana.org"], "maxPages": 2 }'

# Progressive NDJSON stream
curl -N -X POST "${origin}/api/scrape/batch" \\
  -H "Content-Type: application/json" \\
  -d '{ "urls": ["https://example.com", "https://iana.org"] }'`,
    jsExample: (origin) => `const res = await fetch("${origin}/api/scrape/batch", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    urls: ["https://example.com", "https://iana.org"],
    maxPages: 2,
  }),
});

const reader = res.body.getReader();
const decoder = new TextDecoder();
while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  for (const line of decoder.decode(value, { stream: true }).split("\\n")) {
    if (line.trim()) console.log(JSON.parse(line));
  }
}`,
    sampleResponse: `{
  "total": 2,
  "succeeded": 2,
  "failed": 0,
  "totalDurationMs": 940,
  "items": [
    {
      "index": 0,
      "url": "https://example.com",
      "domain": "example.com",
      "status": "done",
      "cached": false,
      "engineUsed": "http-fast",
      "durationMs": 412,
      "result": { "...": "ScrapeResult object" }
    }
  ]
}`,
  },
  {
    id: 'history-list',
    group: 'History',
    method: 'GET',
    path: '/api/history',
    tryPath: '/api/history',
    summary: 'List saved scrape reports',
    description:
      'Returns the 25 most recent hydrated scrape reports stored in Neon PostgreSQL via Drizzle ORM. When DATABASE_URL is not configured in the environment, returns configured: false with an empty array so the client gracefully falls back to browser storage.',
    meta: 'Neon PostgreSQL · Latest 25 reports · No auth required',
    params: [],
    responseHeaders: [
      { name: 'Content-Type', description: 'application/json' },
    ],
    statuses: [
      { code: 200, description: 'Returns { configured, items }.' },
      { code: 500, description: 'Database query failed.' },
    ],
    curlExample: (origin) => `curl "${origin}/api/history"`,
    jsExample: (origin) => `const res = await fetch("${origin}/api/history");
const { configured, items } = await res.json();
console.log("DB configured:", configured, "Saved reports:", items.length);`,
    sampleResponse: `{
  "configured": true,
  "items": [
    {
      "id": "5b7c8e12-4d3a-4c9a-9f1b-123456789abc",
      "domain": "example.com",
      "targetUrl": "https://example.com/",
      "emails": [],
      "phones": [],
      "socials": [],
      "links": []
    }
  ]
}`,
  },
  {
    id: 'history-clear',
    group: 'History',
    method: 'DELETE',
    path: '/api/history',
    tryPath: '/api/history',
    summary: 'Clear all saved scrape reports',
    description:
      'Deletes all rows from scrape_reports in Neon PostgreSQL. Related contacts, social profiles, and links are removed automatically via ON DELETE CASCADE foreign keys.',
    meta: 'Destructive · Cascades child tables',
    params: [],
    responseHeaders: [
      { name: 'Content-Type', description: 'application/json' },
    ],
    statuses: [
      { code: 200, description: 'Returns { configured, cleared }.' },
      { code: 500, description: 'Database delete failed.' },
    ],
    requiresConfirm: true,
    curlExample: (origin) => `curl -X DELETE "${origin}/api/history"`,
    jsExample: (origin) => `const res = await fetch("${origin}/api/history", {
  method: "DELETE",
});
console.log(await res.json());`,
    sampleResponse: `{
  "configured": true,
  "cleared": true
}`,
  },
  {
    id: 'history-delete-one',
    group: 'History',
    method: 'DELETE',
    path: '/api/history/{id}',
    summary: 'Delete a saved report by UUID',
    description:
      'Removes a single saved scrape report and its cascaded child records (contacts, social profiles, links). Validates UUID format before hitting PostgreSQL.',
    meta: 'UUID validation · Cascades child rows',
    params: [
      {
        name: 'id',
        location: 'path',
        type: 'string (uuid)',
        required: true,
        description: 'UUID identifier of the saved report.',
      },
    ],
    responseHeaders: [
      { name: 'Content-Type', description: 'application/json' },
    ],
    statuses: [
      { code: 200, description: 'Report deleted successfully.' },
      { code: 400, description: 'Invalid UUID format.' },
      { code: 404, description: 'Report not found.' },
      { code: 500, description: 'Database delete failed.' },
    ],
    defaultPathParam: '00000000-0000-4000-8000-000000000000',
    curlExample: (origin) =>
      `curl -X DELETE "${origin}/api/history/5b7c8e12-4d3a-4c9a-9f1b-123456789abc"`,
    jsExample: (origin) => `const reportId = "5b7c8e12-4d3a-4c9a-9f1b-123456789abc";
const res = await fetch(\`${origin}/api/history/\${encodeURIComponent(reportId)}\`, {
  method: "DELETE",
});
console.log(res.status, await res.json());`,
    sampleResponse: `{
  "configured": true,
  "deleted": true
}`,
  },
  {
    id: 'health-check',
    group: 'Health',
    method: 'GET',
    path: '/api/health',
    tryPath: '/api/health',
    summary: 'Check backend and Playwright readiness',
    description:
      'Reports whether the Next.js API is running, whether Neon PostgreSQL is configured, and whether the optional FastAPI + Playwright worker (FASTAPI_SCRAPER_URL) is configured, reachable, and has a warm Chromium browser ready. Never exposes secrets or upstream URLs.',
    meta: 'No cache · Lightweight probe',
    params: [],
    responseHeaders: [
      { name: 'Cache-Control', description: 'no-store' },
      { name: 'Content-Type', description: 'application/json' },
    ],
    statuses: [
      { code: 200, description: 'Returns { status, database, playwrightService }.' },
    ],
    curlExample: (origin) => `curl "${origin}/api/health"`,
    jsExample: (origin) => `const res = await fetch("${origin}/api/health");
const health = await res.json();
console.log(health.playwrightService);`,
    sampleResponse: `{
  "status": "ok",
  "database": true,
  "playwrightService": {
    "configured": true,
    "healthy": true,
    "browserReady": true
  }
}`,
  },
  {
    id: 'openapi-spec',
    group: 'Specification',
    method: 'GET',
    path: '/api/openapi',
    tryPath: '/api/openapi',
    summary: 'OpenAPI 3.1 JSON specification',
    description:
      'Serves the machine-readable OpenAPI 3.1.0 schema covering all LinkScope endpoints and payload models for import into Postman, Insomnia, Swagger UI, or typed SDK generators.',
    meta: 'OpenAPI 3.1.0 · Cached 5 min',
    params: [],
    responseHeaders: [
      { name: 'Cache-Control', description: 'public, max-age=300' },
      { name: 'Content-Type', description: 'application/json' },
    ],
    statuses: [
      { code: 200, description: 'Returns the OpenAPI 3.1 JSON document.' },
    ],
    curlExample: (origin) => `curl "${origin}/api/openapi"`,
    jsExample: (origin) => `const res = await fetch("${origin}/api/openapi");
const spec = await res.json();
console.log(spec.openapi, Object.keys(spec.paths));`,
    sampleResponse: `{
  "openapi": "3.1.0",
  "info": {
    "title": "LinkScope API",
    "version": "2.0.0"
  },
  "paths": {
    "/api/scrape": { "post": { "..." : "..." } },
    "/api/scrape/batch": { "post": { "..." : "..." } },
    "/api/history": { "get": { "..." : "..." }, "delete": { "..." : "..." } },
    "/api/history/{id}": { "delete": { "..." : "..." } },
    "/api/health": { "get": { "..." : "..." } },
    "/api/openapi": { "get": { "..." : "..." } }
  }
}`,
  },
];

const GROUPS: Array<EndpointDoc['group']> = ['Scraping', 'History', 'Health', 'Specification'];

function methodTextClass(method: HttpMethod): string {
  switch (method) {
    case 'POST':
      return 'text-blue-700';
    case 'GET':
      return 'text-emerald-700';
    case 'DELETE':
      return 'text-rose-700';
  }
}

function statusTextClass(code: number): string {
  if (code >= 200 && code < 300) return 'text-emerald-700';
  if (code >= 400 && code < 500) return 'text-amber-700';
  return 'text-rose-700';
}

interface TryResponseState {
  status: number;
  statusText: string;
  durationMs: number;
  headers: Array<{ key: string; value: string }>;
  body: string;
  error?: string;
}

async function executeTimedRequest(
  requestPath: string,
  init: RequestInit
): Promise<TryResponseState> {
  const startedAt = Date.now();
  try {
    const response = await fetch(requestPath, init);
    const durationMs = Math.max(1, Date.now() - startedAt);
    const text = await response.text();
    let formatted = text;
    try {
      formatted = JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      // leave plain text untouched
    }

    const interestingHeaders: Array<{ key: string; value: string }> = [];
    for (const name of ['content-type', 'x-engine', 'x-cache', 'x-db-saved', 'retry-after']) {
      const value = response.headers.get(name);
      if (value) interestingHeaders.push({ key: name, value });
    }

    return {
      status: response.status,
      statusText: response.statusText || (response.ok ? 'OK' : 'Error'),
      durationMs,
      headers: interestingHeaders,
      body: formatted,
    };
  } catch {
    return {
      status: 0,
      statusText: 'Network Error',
      durationMs: Math.max(1, Date.now() - startedAt),
      headers: [],
      body: '',
      error: 'Could not reach the API endpoint.',
    };
  }
}

interface ApiDocsViewProps {
  onCopyText: (text: string, label: string) => void;
}

export function ApiDocsView({ onCopyText }: ApiDocsViewProps) {
  const [selectedId, setSelectedId] = useState<string>(ENDPOINTS[0].id);
  const [codeLang, setCodeLang] = useState<'curl' | 'js'>('curl');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [bodyDrafts, setBodyDrafts] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const ep of ENDPOINTS) {
      if (ep.defaultBody) initial[ep.id] = ep.defaultBody;
    }
    return initial;
  });
  const [pathDrafts, setPathDrafts] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const ep of ENDPOINTS) {
      if (ep.defaultPathParam) initial[ep.id] = ep.defaultPathParam;
    }
    return initial;
  });
  const [confirmClear, setConfirmClear] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [tryResults, setTryResults] = useState<Record<string, TryResponseState>>({});

  const endpoint = ENDPOINTS.find((ep) => ep.id === selectedId) ?? ENDPOINTS[0];
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://your-host.example';

  const markCopied = (key: string, text: string, label: string) => {
    onCopyText(text, label);
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((current) => (current === key ? null : current));
    }, 1800);
  };

  const handleDownloadSpec = () => {
    downloadTextFile(
      JSON.stringify(OPENAPI_SPEC, null, 2),
      'linkscope-openapi.json',
      'application/json'
    );
  };

  const handleSelectEndpoint = (id: string) => {
    setSelectedId(id);
    setConfirmClear(false);
  };

  const handleSendTryRequest = async () => {
    if (endpoint.requiresConfirm && !confirmClear) {
      setConfirmClear(true);
      return;
    }

    let requestPath = endpoint.tryPath ?? endpoint.path;
    if (endpoint.id === 'history-delete-one') {
      const idValue = (pathDrafts[endpoint.id] ?? '').trim();
      if (!idValue) {
        setTryResults((prev) => ({
          ...prev,
          [endpoint.id]: {
            status: 0,
            statusText: 'Validation',
            durationMs: 0,
            headers: [],
            body: '',
            error: 'Please enter a report UUID before sending the request.',
          },
        }));
        return;
      }
      requestPath = `/api/history/${encodeURIComponent(idValue)}`;
    }

    // Strict same-origin guard: only /api/* routes are permitted
    if (!requestPath.startsWith('/api/')) return;

    const init: RequestInit = { method: endpoint.method };
    if (endpoint.method === 'POST') {
      const rawBody = bodyDrafts[endpoint.id] ?? '{}';
      try {
        JSON.parse(rawBody);
      } catch {
        setTryResults((prev) => ({
          ...prev,
          [endpoint.id]: {
            status: 0,
            statusText: 'Invalid JSON',
            durationMs: 0,
            headers: [],
            body: '',
            error: 'Request body must be valid JSON.',
          },
        }));
        return;
      }
      init.headers = { 'Content-Type': 'application/json' };
      init.body = rawBody;
    }

    setIsSending(true);
    setConfirmClear(false);
    const result = await executeTimedRequest(requestPath, init);
    setTryResults((prev) => ({
      ...prev,
      [endpoint.id]: result,
    }));
    setIsSending(false);
  };

  const snippet = codeLang === 'curl' ? endpoint.curlExample(origin) : endpoint.jsExample(origin);
  const currentTryResult = tryResults[endpoint.id];

  return (
    <div className="space-y-6">
      {/* Top Documentation Header */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              API documentation
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
              REST reference for LinkScope single-site scraping, progressive NDJSON batch extraction, Neon PostgreSQL history, and OpenAPI 3.1 schema access.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                Public HTTP/HTTPS only · Private IPs blocked
              </span>
              <span aria-hidden="true">·</span>
              <span>No auth token required</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-700">OpenAPI 3.1.0</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href="/api/openapi"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span>OpenAPI JSON</span>
            </a>
            <button
              type="button"
              onClick={handleDownloadSpec}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download Spec</span>
            </button>
          </div>
        </div>
      </section>

      {/* 2-Column Docs Explorer */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* Left Endpoint Directory */}
        <aside
          aria-label="API endpoints"
          className="h-fit rounded-lg border border-slate-200 bg-white p-3"
        >
          {GROUPS.map((group, groupIndex) => (
            <div key={group} className={groupIndex > 0 ? 'mt-4 border-t border-slate-100 pt-3' : ''}>
              <h2 className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {group}
              </h2>
              <div className="space-y-0.5">
                {ENDPOINTS.filter((ep) => ep.group === group).map((ep) => {
                  const active = ep.id === endpoint.id;
                  return (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => handleSelectEndpoint(ep.id)}
                      className={`flex w-full items-center gap-2 rounded-md px-2 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                        active
                          ? 'bg-slate-100 text-slate-900'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <span
                        className={`w-12 shrink-0 font-mono text-[11px] font-semibold ${methodTextClass(
                          ep.method
                        )}`}
                      >
                        {ep.method}
                      </span>
                      <span className="min-w-0 truncate font-mono text-xs">{ep.path}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </aside>

        {/* Right Detail Panel */}
        <div className="min-w-0 space-y-6">
          {/* Endpoint Overview */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                <span className={`font-mono text-xs font-bold ${methodTextClass(endpoint.method)}`}>
                  {endpoint.method}
                </span>
                <code className="break-all font-mono text-sm font-semibold text-slate-900 sm:text-base">
                  {endpoint.path}
                </code>
              </div>
              <button
                type="button"
                onClick={() =>
                  markCopied(`path-${endpoint.id}`, `${origin}${endpoint.path}`, 'endpoint URL')
                }
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                {copiedKey === `path-${endpoint.id}` ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Copy URL</span>
              </button>
            </div>

            <h2 className="mt-4 font-display text-lg font-semibold text-slate-900">
              {endpoint.summary}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{endpoint.description}</p>
            <p className="mt-3 text-xs font-medium text-slate-500">{endpoint.meta}</p>

            {/* Parameters Table */}
            {endpoint.params.length > 0 && (
              <div className="mt-6">
                <h3 className="font-display text-sm font-semibold text-slate-900">Parameters</h3>
                <div className="mt-2 overflow-x-auto rounded-md border border-slate-200">
                  <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <th className="px-3 py-2 font-medium">Name</th>
                        <th className="px-3 py-2 font-medium">In</th>
                        <th className="px-3 py-2 font-medium">Type</th>
                        <th className="px-3 py-2 font-medium">Description</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {endpoint.params.map((param) => (
                        <tr key={`${param.location}-${param.name}`}>
                          <td className="px-3 py-2.5 align-top font-mono font-semibold text-slate-900 whitespace-nowrap">
                            {param.name}
                            {param.required && (
                              <span className="ml-1 font-sans text-[10px] font-medium text-rose-600">
                                req
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 align-top text-slate-500 whitespace-nowrap">
                            {param.location}
                          </td>
                          <td className="px-3 py-2.5 align-top font-mono text-slate-700 whitespace-nowrap">
                            {param.type}
                          </td>
                          <td className="px-3 py-2.5 align-top text-slate-600">
                            {param.description}
                            {param.defaultValue && (
                              <span className="ml-1 text-slate-400">
                                Default: <code className="font-mono">{param.defaultValue}</code>
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Response Headers & Status Codes */}
            <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Response headers
                </h3>
                <div className="mt-2 divide-y divide-slate-100 rounded-md border border-slate-200">
                  {endpoint.responseHeaders.map((header) => (
                    <div key={header.name} className="px-3 py-2.5 text-xs">
                      <code className="font-mono font-semibold text-slate-900">{header.name}</code>
                      <p className="mt-0.5 text-slate-600">{header.description}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">Status codes</h3>
                <div className="mt-2 divide-y divide-slate-100 rounded-md border border-slate-200">
                  {endpoint.statuses.map((st) => (
                    <div key={st.code} className="flex items-start gap-3 px-3 py-2.5 text-xs">
                      <span
                        className={`w-8 shrink-0 font-mono font-semibold tabular-nums ${statusTextClass(
                          st.code
                        )}`}
                      >
                        {st.code}
                      </span>
                      <span className="text-slate-600">{st.description}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Code Examples & Sample Response */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-4 border-b border-transparent">
                <button
                  type="button"
                  onClick={() => setCodeLang('curl')}
                  className={`border-b-2 pb-1 text-xs font-semibold transition-colors ${
                    codeLang === 'curl'
                      ? 'border-blue-700 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  cURL
                </button>
                <button
                  type="button"
                  onClick={() => setCodeLang('js')}
                  className={`border-b-2 pb-1 text-xs font-semibold transition-colors ${
                    codeLang === 'js'
                      ? 'border-blue-700 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  JavaScript fetch
                </button>
              </div>
              <button
                type="button"
                onClick={() => markCopied(`code-${endpoint.id}-${codeLang}`, snippet, 'example')}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                {copiedKey === `code-${endpoint.id}-${codeLang}` ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Copy</span>
              </button>
            </div>

            <pre className="mt-3 overflow-x-auto rounded-md bg-[#0f172a] p-4 font-mono text-xs leading-relaxed text-slate-100">
              <code>{snippet}</code>
            </pre>

            <h3 className="mt-5 font-display text-sm font-semibold text-slate-900">
              Sample response
            </h3>
            <pre className="mt-2 overflow-x-auto rounded-md bg-[#0f172a] p-4 font-mono text-xs leading-relaxed text-slate-100">
              <code>{endpoint.sampleResponse}</code>
            </pre>
          </section>

          {/* Interactive Try-It Panel (same-origin /api/* only) */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Try this endpoint
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Sends a live same-origin request to{' '}
                  <code className="font-mono text-slate-700">
                    {endpoint.tryPath ?? endpoint.path}
                  </code>
                  .
                </p>
              </div>
              <button
                type="button"
                onClick={handleSendTryRequest}
                disabled={isSending}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium text-white transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${
                  confirmClear
                    ? 'bg-rose-700 hover:bg-rose-800 focus-visible:ring-rose-600'
                    : 'bg-blue-700 hover:bg-blue-800 focus-visible:ring-blue-600'
                }`}
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {isSending
                    ? 'Sending…'
                    : confirmClear
                      ? 'Confirm Delete All'
                      : 'Send request'}
                </span>
              </button>
            </div>

            {endpoint.id === 'history-delete-one' && (
              <div className="mt-4">
                <label
                  htmlFor="docs-path-id"
                  className="block text-xs font-medium text-slate-700"
                >
                  Report UUID (<code className="font-mono">id</code>)
                </label>
                <input
                  id="docs-path-id"
                  type="text"
                  value={pathDrafts[endpoint.id] ?? ''}
                  onChange={(e) =>
                    setPathDrafts((prev) => ({ ...prev, [endpoint.id]: e.target.value }))
                  }
                  placeholder="xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx"
                  className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
            )}

            {endpoint.method === 'POST' && (
              <div className="mt-4">
                <label
                  htmlFor="docs-request-body"
                  className="block text-xs font-medium text-slate-700"
                >
                  Request JSON body
                </label>
                <textarea
                  id="docs-request-body"
                  rows={8}
                  spellCheck={false}
                  value={bodyDrafts[endpoint.id] ?? ''}
                  onChange={(e) =>
                    setBodyDrafts((prev) => ({ ...prev, [endpoint.id]: e.target.value }))
                  }
                  className="mt-1.5 w-full rounded-md border border-slate-200 bg-[#0f172a] p-3 font-mono text-xs leading-relaxed text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                {endpoint.id === 'scrape-batch' && (
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    The live tester uses <code className="font-mono">?stream=false</code> to render the complete JSON response below.
                  </p>
                )}
              </div>
            )}

            {endpoint.requiresConfirm && confirmClear && (
              <p className="mt-3 text-xs font-medium text-rose-700">
                Warning: clicking Confirm Delete All will permanently clear all saved reports in Neon PostgreSQL.
              </p>
            )}

            {currentTryResult && (
              <div className="mt-4 space-y-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      currentTryResult.status === 0
                        ? 'text-rose-700'
                        : statusTextClass(currentTryResult.status)
                    }`}
                  >
                    {currentTryResult.status === 0
                      ? currentTryResult.statusText
                      : `HTTP ${currentTryResult.status} ${currentTryResult.statusText}`}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="font-mono text-slate-600 tabular-nums">
                    {currentTryResult.durationMs} ms
                  </span>
                  {currentTryResult.headers.map((h) => (
                    <span key={h.key} className="font-mono text-[11px] text-slate-500">
                      {h.key}: {h.value}
                    </span>
                  ))}
                </div>

                {currentTryResult.error ? (
                  <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    {currentTryResult.error}
                  </p>
                ) : (
                  <pre className="max-h-96 overflow-auto rounded-md bg-[#0f172a] p-4 font-mono text-xs leading-relaxed text-slate-100">
                    <code>{currentTryResult.body}</code>
                  </pre>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
