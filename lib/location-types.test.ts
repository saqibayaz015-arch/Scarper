import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLocationWebsiteContactsCsv,
  buildPlacesTextQuery,
  deduplicatePlaces,
  LOCATION_CATEGORIES,
  mergeEnrichmentIntoRows,
  normalizeWebsiteKey,
  sanitizeCityInput,
  toBusinessRow,
  validateLocationSearchInput,
  type LocationBusinessRecord,
} from './location-types';
import {
  classifyPlacesError,
  getBrowserMapsApiKey,
  getServerMapsApiKey,
  MAPS_ATTRIBUTION_ID,
  mapRawGooglePlace,
  PLACES_TEXT_SEARCH_FIELD_MASK,
} from './google-maps';
import type { ScrapeResult } from './types';

function makePlace(overrides: Partial<LocationBusinessRecord> = {}): LocationBusinessRecord {
  return {
    id: 'place_001',
    category: 'cafe',
    categoryLabel: 'Cafe',
    displayName: 'Test Roasters',
    formattedAddress: '100 Main St, Sample City',
    phone: '+1 555-0100',
    websiteUri: 'https://testroasters.example/',
    googleMapsUri: 'https://maps.google.com/?cid=123',
    location: { lat: 10.5, lng: 20.5 },
    rating: 4.6,
    userRatingCount: 120,
    businessStatus: 'OPERATIONAL',
    ...overrides,
  };
}

function makeScrapeResult(overrides: Partial<ScrapeResult> = {}): ScrapeResult {
  return {
    id: 'scan-1',
    targetUrl: 'https://testroasters.example/',
    domain: 'testroasters.example',
    siteTitle: 'Test Roasters',
    siteDescription: '',
    scrapedAt: '2026-01-01T00:00:00.000Z',
    durationMs: 250,
    options: { crawlSubpages: true, maxPages: 4, scrapeSocials: true },
    pages: [],
    emails: [
      {
        value: 'hello@testroasters.example',
        sourceUrl: 'https://testroasters.example/contact',
        method: 'mailto',
        context: 'website',
      },
    ],
    phones: [
      {
        raw: '+1 555-0101',
        normalized: '+15550101',
        sourceUrl: 'https://testroasters.example/contact',
        method: 'tel',
        context: 'website',
      },
    ],
    links: [],
    socials: [
      {
        platform: 'instagram',
        platformLabel: 'Instagram',
        url: 'https://instagram.com/testroasters',
        handle: '@testroasters',
        sourceUrl: 'https://testroasters.example/',
        status: 'extracted',
        statusNote: 'ok',
        emails: [],
        phones: [],
        externalLinks: [],
      },
    ],
    summary: {
      pagesCrawled: 1,
      totalEmails: 1,
      websiteEmails: 1,
      socialEmails: 0,
      totalPhones: 1,
      websitePhones: 1,
      socialPhones: 0,
      internalLinks: 0,
      externalLinks: 0,
      socialProfiles: 1,
      socialsExtracted: 1,
      socialsRestricted: 0,
    },
    warnings: [],
    ...overrides,
  };
}

test('LOCATION_CATEGORIES contains all 5 requested categories with Table A IDs', () => {
  const ids = LOCATION_CATEGORIES.map((c) => c.id);
  assert.deepEqual(ids, ['cafe', 'restaurant', 'lawyer', 'real_estate_agency', 'medical_clinic']);
});

test('sanitizeCityInput strips control chars and collapses whitespace', () => {
  assert.equal(sanitizeCityInput('  Lahore,\n\tPakistan\u0000  '), 'Lahore, Pakistan');
  assert.equal(sanitizeCityInput(null), '');
});

test('validateLocationSearchInput enforces city length, category allowlist, pageSize, and pageToken', () => {
  assert.equal(validateLocationSearchInput({ city: 'A', categories: ['cafe'] }).ok, false);
  assert.equal(validateLocationSearchInput({ city: 'Dubai', categories: ['unknown'] }).ok, false);
  assert.equal(
    validateLocationSearchInput({
      city: 'Dubai',
      categories: ['cafe', 'restaurant'],
      pageToken: 'abc123',
    }).ok,
    false
  );

  const valid = validateLocationSearchInput({
    city: '  London, UK ',
    categories: ['cafe', 'cafe', 'lawyer', 'invalid_cat'],
    pageSize: 99,
    languageCode: 'en-GB',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.value.city, 'London, UK');
    assert.deepEqual(valid.value.categories, ['cafe', 'lawyer']);
    assert.equal(valid.value.pageSize, 20);
    assert.equal(valid.value.languageCode, 'en-GB');
    assert.equal(valid.value.pageToken, null);
  }
});

test('buildPlacesTextQuery builds natural query strings', () => {
  assert.equal(buildPlacesTextQuery('Karachi', 'medical_clinic'), 'medical clinics in Karachi');
  assert.equal(buildPlacesTextQuery('Austin', 'real_estate_agency'), 'real estate agencies in Austin');
});

test('deduplicatePlaces removes duplicate Place IDs while preserving order', () => {
  const list = [
    makePlace({ id: 'p1', displayName: 'First' }),
    makePlace({ id: 'p2', displayName: 'Second' }),
    makePlace({ id: 'p1', displayName: 'Duplicate' }),
  ];
  const deduped = deduplicatePlaces(list);
  assert.deepEqual(
    deduped.map((p) => p.displayName),
    ['First', 'Second']
  );
});

test('normalizeWebsiteKey and mergeEnrichmentIntoRows match across www and trailing slash', () => {
  assert.equal(normalizeWebsiteKey('https://www.Example.COM/'), 'example.com');
  assert.equal(normalizeWebsiteKey('http://example.com'), 'example.com');

  const rows = [
    toBusinessRow(makePlace({ id: 'p1', websiteUri: 'https://www.testroasters.example/' })),
    toBusinessRow(makePlace({ id: 'p2', websiteUri: null })),
  ];
  assert.equal(rows[0].enrichmentStatus, 'idle');
  assert.equal(rows[1].enrichmentStatus, 'no-website');

  const updated = mergeEnrichmentIntoRows(rows, 'testroasters.example', {
    status: 'done',
    result: makeScrapeResult(),
  });
  assert.equal(updated[0].enrichmentStatus, 'done');
  assert.equal(updated[0].enrichmentResult?.emails[0].value, 'hello@testroasters.example');
  assert.equal(updated[1].enrichmentStatus, 'no-website');
});

test('buildLocationWebsiteContactsCsv exports only website-extracted contacts and neutralizes formulas', () => {
  const row = {
    ...toBusinessRow(
      makePlace({
        displayName: 'SECRET_MAPS_TITLE',
        formattedAddress: '999 SECRET_MAPS_ADDRESS',
        phone: '+1 555-9999-MAPS',
      })
    ),
    enrichmentStatus: 'done' as const,
    enrichmentResult: makeScrapeResult({
      emails: [
        {
          value: '=CMD|calc!A0',
          sourceUrl: 'https://testroasters.example/',
          method: 'text',
          context: 'website',
        },
      ],
    }),
  };

  const csv = buildLocationWebsiteContactsCsv([row]);
  assert.ok(csv.includes('place_001'));
  assert.ok(csv.includes('testroasters.example'));
  assert.ok(csv.includes("'=CMD|calc!A0"));
  assert.ok(csv.includes('https://instagram.com/testroasters'));
  assert.equal(csv.includes('SECRET_MAPS_TITLE'), false);
  assert.equal(csv.includes('SECRET_MAPS_ADDRESS'), false);
  assert.equal(csv.includes('555-9999-MAPS'), false);
});

test('google-maps helpers enforce attribution ID, explicit field mask, and key separation', () => {
  assert.equal(MAPS_ATTRIBUTION_ID, 'gmp_mcp_codeassist_v1_aistudio');
  assert.equal(PLACES_TEXT_SEARCH_FIELD_MASK.includes('*'), false);
  assert.equal(PLACES_TEXT_SEARCH_FIELD_MASK.includes(' '), false);
  assert.ok(PLACES_TEXT_SEARCH_FIELD_MASK.includes('places.id'));
  assert.ok(PLACES_TEXT_SEARCH_FIELD_MASK.includes('places.websiteUri'));
  assert.ok(PLACES_TEXT_SEARCH_FIELD_MASK.includes('nextPageToken'));

  assert.equal(
    getServerMapsApiKey({ GOOGLE_MAPS_API_KEY: 'srv-k', VITE_GOOGLE_MAPS_API_KEY: 'web-k' }),
    'srv-k'
  );
  assert.equal(
    getBrowserMapsApiKey({ GOOGLE_MAPS_API_KEY: 'srv-k', VITE_GOOGLE_MAPS_API_KEY: 'web-k' }),
    'web-k'
  );
  assert.equal(getBrowserMapsApiKey({ GOOGLE_MAPS_API_KEY: 'srv-only' }), '');
});

test('mapRawGooglePlace rejects javascript URIs and classifyPlacesError detects quota and referrer errors', () => {
  const mapped = mapRawGooglePlace(
    {
      id: 'p_js',
      displayName: { text: 'Cafe One' },
      websiteUri: 'javascript:alert(1)',
      googleMapsUri: 'https://maps.google.com/?cid=1',
      location: { latitude: 1, longitude: 2 },
    },
    'cafe'
  );
  assert.ok(mapped);
  assert.equal(mapped.websiteUri, null);
  assert.equal(mapped.googleMapsUri, 'https://maps.google.com/?cid=1');

  assert.equal(classifyPlacesError(429, { status: 'RESOURCE_EXHAUSTED' }).kind, 'quota');
  assert.equal(
    classifyPlacesError(403, {
      status: 'PERMISSION_DENIED',
      details: [{ reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }],
    }).kind,
    'referrer_blocked'
  );
  assert.equal(classifyPlacesError(400, { status: 'INVALID_ARGUMENT' }).kind, 'bad_request');
});
