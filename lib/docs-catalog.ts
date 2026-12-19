export type HttpMethod = 'GET' | 'POST' | 'DELETE';

export interface EndpointParam {
  name: string;
  location: 'body' | 'query' | 'path';
  type: string;
  required: boolean;
  defaultValue?: string;
  description: string;
}

export interface EndpointHeader {
  name: string;
  description: string;
}

export interface EndpointStatus {
  code: number;
  description: string;
}

export interface SerializedEndpointDoc {
  id: string;
  group: 'Scraping' | 'History' | 'Health' | 'Specification';
  method: HttpMethod;
  path: string;
  tryPath?: string;
  requiresDocsAuth?: boolean;
  summary: string;
  description: string;
  meta: string;
  params: EndpointParam[];
  responseHeaders: EndpointHeader[];
  statuses: EndpointStatus[];
  defaultBody?: string;
  defaultPathParam?: string;
  requiresConfirm?: boolean;
  curlTemplate: string;
  jsTemplate: string;
  sampleResponse: string;
}

export const DOCS_ENDPOINT_CATALOG: SerializedEndpointDoc[] = [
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
    curlTemplate: `curl -X POST "{{ORIGIN}}/api/scrape" \\
  -H "Content-Type: application/json" \\
  -d '{
    "url": "https://example.com",
    "renderMode": "auto",
    "crawlSubpages": true,
    "maxPages": 4,
    "scrapeSocials": true,
    "forceRefresh": false
  }'`,
    jsTemplate: `const res = await fetch("{{ORIGIN}}/api/scrape", {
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
    curlTemplate: `# Single JSON response
curl -X POST "{{ORIGIN}}/api/scrape/batch?stream=false" \\
  -H "Content-Type: application/json" \\
  -d '{ "urls": ["https://example.com", "https://iana.org"], "maxPages": 2 }'

# Progressive NDJSON stream
curl -N -X POST "{{ORIGIN}}/api/scrape/batch" \\
  -H "Content-Type: application/json" \\
  -d '{ "urls": ["https://example.com", "https://iana.org"] }'`,
    jsTemplate: `const res = await fetch("{{ORIGIN}}/api/scrape/batch", {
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
    id: 'places-search',
    group: 'Scraping',
    method: 'POST',
    path: '/api/places/search',
    tryPath: '/api/places/search',
    summary: 'Search businesses by city (Google Maps)',
    description:
      'Queries the official Google Maps Platform Places API (New) Text Search endpoint for cafes, restaurants, law firms, real estate agencies, or medical clinics in any city. Responses are served live with Cache-Control: no-store and are never persisted or cached. Pass returned websiteUri values to POST /api/scrape/batch to extract public emails and social media links from each business website.',
    meta: '12 req / min per IP · 1–20 / category · Live (no-store)',
    params: [
      {
        name: 'city',
        location: 'body',
        type: 'string',
        required: true,
        description: 'City or city + country name (2 to 120 characters).',
      },
      {
        name: 'categories',
        location: 'body',
        type: 'string[]',
        required: true,
        description:
          'One or more of: "cafe", "restaurant", "lawyer", "real_estate_agency", "medical_clinic".',
      },
      {
        name: 'pageSize',
        location: 'body',
        type: 'integer',
        required: false,
        defaultValue: '10',
        description: 'Results per category (1 to 20).',
      },
      {
        name: 'pageToken',
        location: 'body',
        type: 'string',
        required: false,
        description: 'nextPageToken from a prior single-category response to fetch the next page.',
      },
    ],
    responseHeaders: [
      { name: 'Cache-Control', description: 'no-store, no-cache, must-revalidate' },
      { name: 'Content-Type', description: 'application/json' },
    ],
    statuses: [
      { code: 200, description: 'Returns deduplicated live places array, optional nextPageToken, and partialErrors.' },
      { code: 400, description: 'Invalid city, missing/unknown category, or invalid pagination request.' },
      { code: 429, description: 'Per-IP rate limit or Google Maps Platform quota reached.' },
      { code: 503, description: 'Google Maps API key is not configured on the server.' },
    ],
    defaultBody: JSON.stringify(
      {
        city: 'London, UK',
        categories: ['cafe'],
        pageSize: 5,
      },
      null,
      2
    ),
    curlTemplate: `curl -X POST "{{ORIGIN}}/api/places/search" \\
  -H "Content-Type: application/json" \\
  -d '{ "city": "London, UK", "categories": ["cafe"], "pageSize": 5 }'`,
    jsTemplate: `const res = await fetch("{{ORIGIN}}/api/places/search", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    city: "London, UK",
    categories: ["cafe", "lawyer"],
    pageSize: 10,
  }),
});
const data = await res.json();
console.log(data.places.length);`,
    sampleResponse: `{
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
    meta: 'Neon PostgreSQL · Latest 25 reports',
    params: [],
    responseHeaders: [{ name: 'Content-Type', description: 'application/json' }],
    statuses: [
      { code: 200, description: 'Returns { configured, items }.' },
      { code: 500, description: 'Database query failed.' },
    ],
    curlTemplate: `curl "{{ORIGIN}}/api/history"`,
    jsTemplate: `const res = await fetch("{{ORIGIN}}/api/history");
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
    responseHeaders: [{ name: 'Content-Type', description: 'application/json' }],
    statuses: [
      { code: 200, description: 'Returns { configured, cleared }.' },
      { code: 500, description: 'Database delete failed.' },
    ],
    requiresConfirm: true,
    curlTemplate: `curl -X DELETE "{{ORIGIN}}/api/history"`,
    jsTemplate: `const res = await fetch("{{ORIGIN}}/api/history", {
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
    responseHeaders: [{ name: 'Content-Type', description: 'application/json' }],
    statuses: [
      { code: 200, description: 'Report deleted successfully.' },
      { code: 400, description: 'Invalid UUID format.' },
      { code: 404, description: 'Report not found.' },
      { code: 500, description: 'Database delete failed.' },
    ],
    defaultPathParam: '00000000-0000-4000-8000-000000000000',
    curlTemplate: `curl -X DELETE "{{ORIGIN}}/api/history/5b7c8e12-4d3a-4c9a-9f1b-123456789abc"`,
    jsTemplate: `const reportId = "5b7c8e12-4d3a-4c9a-9f1b-123456789abc";
const res = await fetch(\`{{ORIGIN}}/api/history/\${encodeURIComponent(reportId)}\`, {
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
    statuses: [{ code: 200, description: 'Returns { status, database, playwrightService }.' }],
    curlTemplate: `curl "{{ORIGIN}}/api/health"`,
    jsTemplate: `const res = await fetch("{{ORIGIN}}/api/health");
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
    requiresDocsAuth: true,
    summary: 'OpenAPI 3.1 JSON specification',
    description:
      'Serves the machine-readable OpenAPI 3.1.0 schema covering all LinkScope endpoints and payload models. Protected behind the /docs session Bearer token obtained from POST /api/docs/auth.',
    meta: 'OpenAPI 3.1.0 · Bearer token required · no-store',
    params: [],
    responseHeaders: [
      { name: 'Cache-Control', description: 'no-store' },
      { name: 'Content-Type', description: 'application/json' },
    ],
    statuses: [
      { code: 200, description: 'Returns the OpenAPI 3.1 JSON document.' },
      { code: 401, description: 'Missing, expired, or invalid docs session token.' },
    ],
    curlTemplate: `curl -H "Authorization: Bearer <DOCS_TOKEN>" "{{ORIGIN}}/api/openapi"`,
    jsTemplate: `const res = await fetch("{{ORIGIN}}/api/openapi", {
  headers: { Authorization: \`Bearer \${docsToken}\` },
});
const spec = await res.json();
console.log(spec.openapi, Object.keys(spec.paths));`,
    sampleResponse: `{
  "openapi": "3.1.0",
  "info": {
    "title": "LinkScope API",
    "version": "2.0.0"
  },
  "paths": {
    "/api/scrape": { "post": { "...": "..." } },
    "/api/scrape/batch": { "post": { "...": "..." } },
    "/api/history": { "get": { "...": "..." }, "delete": { "...": "..." } },
    "/api/history/{id}": { "delete": { "...": "..." } },
    "/api/health": { "get": { "...": "..." } },
    "/api/openapi": { "get": { "...": "..." } }
  }
}`,
  },
];
