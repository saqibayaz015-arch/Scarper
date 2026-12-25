import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCommonContactFallbacks,
  deduplicatePhones,
  detectSpaShell,
  extractPageBundle,
} from './extractors';
import { getFastApiConfig, mapFastApiResponseToScrapeResult } from './fastapi-client';
import { normalizeScrapeOptions, shouldEscalateToBrowser } from './scrape-engine';
import type { PhoneRecord, ScrapeResult } from './types';

function makeBaseResult(overrides: Partial<ScrapeResult> = {}): ScrapeResult {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    targetUrl: 'https://acme.example/',
    domain: 'acme.example',
    siteTitle: 'Acme',
    siteDescription: '',
    scrapedAt: '2026-04-12T00:00:00.000Z',
    durationMs: 120,
    options: { crawlSubpages: true, maxPages: 4, scrapeSocials: true, renderMode: 'auto' },
    pages: [
      {
        url: 'https://acme.example/',
        title: 'Acme',
        status: 200,
        ok: true,
        emailsFound: 0,
        phonesFound: 0,
        linksFound: 0,
      },
    ],
    emails: [],
    phones: [],
    links: [],
    socials: [],
    summary: {
      pagesCrawled: 1,
      totalEmails: 0,
      websiteEmails: 0,
      socialEmails: 0,
      totalPhones: 0,
      websitePhones: 0,
      socialPhones: 0,
      internalLinks: 0,
      externalLinks: 0,
      socialProfiles: 0,
      socialsExtracted: 0,
      socialsRestricted: 0,
    },
    warnings: [],
    ...overrides,
  };
}

test('extractPageBundle extracts microdata, data attributes, __NEXT_DATA__, meta refresh, and SPA hints in one pass', () => {
  const html = `<!doctype html>
    <html>
      <head>
        <title>Acme Studio</title>
        <meta name="description" content="Reach meta@acme.example" />
        <meta http-equiv="refresh" content="0; url=/home" />
      </head>
      <body>
        <span data-email="data@acme.example" data-phone="+1 (415) 555-0100"></span>
        <span itemprop="email">micro@acme.example</span>
        <span itemprop="telephone">+44 20 7946 0958</span>
        <a href="https://wa.me/923001234567">WhatsApp</a>
        <a href="/contact">Contact Us</a>
        <script id="__NEXT_DATA__" type="application/json">
          {"props":{"pageProps":{"contactEmail":"next@acme.example","supportPhone":"+1 415 555 0100"}}}
        </script>
      </body>
    </html>`;

  const bundle = extractPageBundle(html, 'https://acme.example/', 'acme.example', 'website', undefined, 200);
  const emails = bundle.emails.map((e) => e.value).sort();
  assert.deepEqual(emails, ['data@acme.example', 'meta@acme.example', 'micro@acme.example', 'next@acme.example']);

  const phones = bundle.phones.map((p) => p.normalized).sort();
  assert.deepEqual(phones, ['+14155550100', '+442079460958', '+923001234567']);
  assert.equal(bundle.metaRefreshUrl, 'https://acme.example/home');
  assert.equal(bundle.renderHint.likelySpa, true);
  assert.ok(bundle.renderHint.reasons.some((r) => r.toLowerCase().includes('meta refresh')));
});

test('detectSpaShell flags empty SPA root, noscript prompts, and 403 challenge responses', () => {
  const reactShell = '<html><head><title>App</title></head><body><div id="root"></div><noscript>You need to enable JavaScript to run this app.</noscript></body></html>';
  assert.equal(detectSpaShell(reactShell, '', 'App', 0, 200).likelySpa, true);

  const blocked = '<html><head><title>Just a moment...</title></head><body>Checking your browser</body></html>';
  const blockedHint = detectSpaShell(blocked, 'Checking your browser', 'Just a moment...', 0, 403);
  assert.equal(blockedHint.likelySpa, true);
  assert.ok(blockedHint.reasons.some((r) => r.includes('403')));

  const normal = '<html><head><title>Acme</title></head><body>' + 'Hello world '.repeat(40) + '</body></html>';
  assert.equal(detectSpaShell(normal, 'Hello world '.repeat(40), 'Acme', 12, 200).likelySpa, false);
});

test('deduplicatePhones collapses trailing substrings and prefers international + prefix', () => {
  const items: PhoneRecord[] = [
    { raw: '415-555-0199', normalized: '4155550199', sourceUrl: 'https://acme.example/', method: 'text', context: 'website' },
    { raw: '+1 415 555 0199', normalized: '+14155550199', sourceUrl: 'https://acme.example/contact', method: 'tel', context: 'website' },
    { raw: '14155550199', normalized: '14155550199', sourceUrl: 'https://acme.example/about', method: 'meta', context: 'website' },
  ];
  const deduped = deduplicatePhones(items);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].normalized, '+14155550199');
});

test('buildCommonContactFallbacks returns bounded origin-relative paths', () => {
  assert.deepEqual(buildCommonContactFallbacks('https://acme.example/en/home', 2), [
    'https://acme.example/contact',
    'https://acme.example/contact-us',
  ]);
  assert.deepEqual(buildCommonContactFallbacks('https://acme.example/', 0), []);
});

test('normalizeScrapeOptions clamps maxPages 1-8, handles non-finite numbers, and validates renderMode', () => {
  assert.deepEqual(normalizeScrapeOptions({ maxPages: 99, renderMode: 'browser' }), {
    crawlSubpages: true,
    maxPages: 8,
    scrapeSocials: true,
    forceRefresh: false,
    renderMode: 'browser',
  });
  assert.equal(normalizeScrapeOptions({ maxPages: 0 }).maxPages, 1);
  assert.equal(normalizeScrapeOptions({ maxPages: Number.NaN }).maxPages, 4);
  assert.equal(normalizeScrapeOptions({ renderMode: 'invalid' }).renderMode, 'auto');
  assert.equal(normalizeScrapeOptions({ renderMode: 'fast' }).renderMode, 'fast');
});

test('shouldEscalateToBrowser escalates on SPA shell, 403, or barren page, and stays on HTTP when rich', () => {
  assert.equal(
    shouldEscalateToBrowser(makeBaseResult({ renderHint: { likelySpa: true, reasons: ['Empty root'] } })),
    true
  );
  assert.equal(
    shouldEscalateToBrowser(
      makeBaseResult({
        pages: [{ url: 'https://acme.example/', title: 'Blocked', status: 403, ok: false, emailsFound: 0, phonesFound: 0, linksFound: 0 }],
      })
    ),
    true
  );
  assert.equal(shouldEscalateToBrowser(makeBaseResult()), true);
  assert.equal(
    shouldEscalateToBrowser(
      makeBaseResult({
        summary: {
          ...makeBaseResult().summary,
          totalEmails: 1,
          websiteEmails: 1,
          internalLinks: 4,
        },
        renderHint: { likelySpa: false, reasons: [] },
      })
    ),
    false
  );
});

test('getFastApiConfig parses valid URLs, strips quotes/slashes, and rejects unsupported schemes', () => {
  assert.deepEqual(
    getFastApiConfig({
      FASTAPI_SCRAPER_URL: '"https://scraper.example.com///"',
      FASTAPI_API_KEY: "'secret-token'",
    } as unknown as NodeJS.ProcessEnv),
    { baseUrl: 'https://scraper.example.com', apiKey: 'secret-token' }
  );
  assert.equal(getFastApiConfig({ FASTAPI_SCRAPER_URL: 'ftp://scraper.example.com' } as unknown as NodeJS.ProcessEnv), null);
  assert.equal(getFastApiConfig({ FASTAPI_SCRAPER_URL: 'not-a-url' } as unknown as NodeJS.ProcessEnv), null);
  assert.equal(getFastApiConfig({} as unknown as NodeJS.ProcessEnv), null);
});

test('mapFastApiResponseToScrapeResult maps snake_case payload into ScrapeResult summary', () => {
  const mapped = mapFastApiResponseToScrapeResult(
    {
      target_url: 'https://acme.example/',
      domain: 'acme.example',
      site_title: 'Acme SPA',
      engine_used: 'fastapi-playwright',
      duration_ms: 842.6,
      cached: false,
      pages: [{ url: 'https://acme.example/', title: 'Acme SPA', status: 200, ok: true, emails_found: 1, phones_found: 1, links_found: 1 }],
      emails: [{ value: 'hi@acme.example', source_url: 'https://acme.example/', method: 'mailto', context: 'website' }],
      phones: [{ raw: '+1 415-555-0101', normalized: '+14155550101', source_url: 'https://acme.example/', method: 'tel', context: 'website' }],
      links: [{ url: 'https://acme.example/about', text: 'About', type: 'internal', source_url: 'https://acme.example/' }],
      socials: [
        {
          platform: 'github',
          platform_label: 'GitHub',
          url: 'https://github.com/acme',
          handle: '@acme',
          source_url: 'https://acme.example/',
          status: 'extracted',
          status_note: 'ok',
          emails: [],
          phones: [],
          external_links: [],
        },
      ],
      render_hint: { likely_spa: true, reasons: ['Empty root'] },
      warnings: [],
    },
    { crawlSubpages: true, maxPages: 4, scrapeSocials: true, renderMode: 'auto' }
  );

  assert.equal(mapped.engineUsed, 'fastapi-playwright');
  assert.equal(mapped.durationMs, 843);
  assert.equal(mapped.summary.totalEmails, 1);
  assert.equal(mapped.summary.totalPhones, 1);
  assert.equal(mapped.summary.internalLinks, 1);
  assert.equal(mapped.summary.socialProfiles, 1);
  assert.equal(mapped.summary.socialsExtracted, 1);
  assert.equal(mapped.renderHint?.likelySpa, true);
});
