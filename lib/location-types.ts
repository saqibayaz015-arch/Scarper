import type { ScrapeResult } from './types';

export type LocationCategoryId =
  | 'cafe'
  | 'restaurant'
  | 'lawyer'
  | 'real_estate_agency'
  | 'medical_clinic';

export interface LocationCategoryConfig {
  id: LocationCategoryId;
  label: string;
  shortLabel: string;
  /** Used in Places API (New) Text Search textQuery: "<queryLabel> in <city>" */
  queryLabel: string;
  /** Verified Google Maps Places API (New) Table A place type */
  includedType: LocationCategoryId;
  pinBackground: string;
  pinBorder: string;
}

export const LOCATION_CATEGORIES: readonly LocationCategoryConfig[] = [
  {
    id: 'cafe',
    label: 'Cafes',
    shortLabel: 'Cafe',
    queryLabel: 'cafes',
    includedType: 'cafe',
    pinBackground: '#b45309',
    pinBorder: '#78350f',
  },
  {
    id: 'restaurant',
    label: 'Restaurants',
    shortLabel: 'Restaurant',
    queryLabel: 'restaurants',
    includedType: 'restaurant',
    pinBackground: '#be123c',
    pinBorder: '#881337',
  },
  {
    id: 'lawyer',
    label: 'Law Firms',
    shortLabel: 'Law Firm',
    queryLabel: 'law firms',
    includedType: 'lawyer',
    pinBackground: '#1d4ed8',
    pinBorder: '#1e3a8a',
  },
  {
    id: 'real_estate_agency',
    label: 'Real Estate',
    shortLabel: 'Real Estate',
    queryLabel: 'real estate agencies',
    includedType: 'real_estate_agency',
    pinBackground: '#047857',
    pinBorder: '#064e3b',
  },
  {
    id: 'medical_clinic',
    label: 'Clinics',
    shortLabel: 'Clinic',
    queryLabel: 'medical clinics',
    includedType: 'medical_clinic',
    pinBackground: '#0f766e',
    pinBorder: '#134e4a',
  },
] as const;

export const LOCATION_CATEGORY_MAP: Record<LocationCategoryId, LocationCategoryConfig> = {
  cafe: LOCATION_CATEGORIES[0],
  restaurant: LOCATION_CATEGORIES[1],
  lawyer: LOCATION_CATEGORIES[2],
  real_estate_agency: LOCATION_CATEGORIES[3],
  medical_clinic: LOCATION_CATEGORIES[4],
};

export const DEFAULT_LOCATION_CATEGORIES: LocationCategoryId[] = ['cafe'];
export const MIN_CITY_LENGTH = 2;
export const MAX_CITY_LENGTH = 120;
export const MIN_PLACES_PAGE_SIZE = 1;
export const MAX_PLACES_PAGE_SIZE = 20;
export const DEFAULT_PLACES_PAGE_SIZE = 10;
export const MAX_PAGE_TOKEN_LENGTH = 1024;

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export type PlaceEnrichmentStatus = 'idle' | 'queued' | 'scanning' | 'done' | 'error' | 'no-website';

export interface LocationBusinessRecord {
  id: string;
  category: LocationCategoryId;
  categoryLabel: string;
  displayName: string;
  formattedAddress: string;
  phone: string | null;
  websiteUri: string | null;
  googleMapsUri: string | null;
  location: LatLngPoint | null;
  rating: number | null;
  userRatingCount: number | null;
  businessStatus: string | null;
}

export interface LocationBusinessRow extends LocationBusinessRecord {
  enrichmentStatus: PlaceEnrichmentStatus;
  enrichmentError?: string;
  enrichmentResult?: ScrapeResult;
}

export interface LocationSearchPartialError {
  category: LocationCategoryId;
  message: string;
}

export interface LocationSearchResponse {
  city: string;
  categories: LocationCategoryId[];
  pageSize: number;
  places: LocationBusinessRecord[];
  nextPageToken: string | null;
  partialErrors: LocationSearchPartialError[];
  quotaExceeded?: boolean;
}

export interface ValidatedLocationSearchInput {
  city: string;
  categories: LocationCategoryId[];
  pageSize: number;
  pageToken: string | null;
  languageCode: string;
}

export function isLocationCategoryId(value: unknown): value is LocationCategoryId {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(LOCATION_CATEGORY_MAP, value)
  );
}

export function sanitizeCityInput(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  // Remove ASCII control characters and collapse whitespace
  return raw
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validateLocationSearchInput(
  payload: unknown
): { ok: true; value: ValidatedLocationSearchInput } | { ok: false; error: string } {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, error: 'Invalid search payload.' };
  }
  const body = payload as Record<string, unknown>;
  const city = sanitizeCityInput(body.city);
  if (city.length < MIN_CITY_LENGTH) {
    return { ok: false, error: 'Please enter a city name (at least 2 characters).' };
  }
  if (city.length > MAX_CITY_LENGTH) {
    return { ok: false, error: `City name must be ${MAX_CITY_LENGTH} characters or fewer.` };
  }

  let categories: LocationCategoryId[] = [];
  if (Array.isArray(body.categories)) {
    const seen = new Set<LocationCategoryId>();
    for (const item of body.categories) {
      if (isLocationCategoryId(item) && !seen.has(item)) {
        seen.add(item);
        categories.push(item);
      }
    }
  } else if (isLocationCategoryId(body.category)) {
    categories = [body.category];
  }

  if (categories.length === 0) {
    return {
      ok: false,
      error: 'Please select at least one business category (Cafes, Restaurants, Law Firms, Real Estate, or Clinics).',
    };
  }

  const parsedSize =
    typeof body.pageSize === 'number'
      ? body.pageSize
      : typeof body.pageSize === 'string'
        ? Number.parseInt(body.pageSize, 10)
        : DEFAULT_PLACES_PAGE_SIZE;
  const pageSize = Number.isFinite(parsedSize)
    ? Math.max(MIN_PLACES_PAGE_SIZE, Math.min(MAX_PLACES_PAGE_SIZE, Math.trunc(parsedSize)))
    : DEFAULT_PLACES_PAGE_SIZE;

  let pageToken: string | null = null;
  if (typeof body.pageToken === 'string' && body.pageToken.trim().length > 0) {
    const trimmedToken = body.pageToken.trim();
    if (trimmedToken.length > MAX_PAGE_TOKEN_LENGTH) {
      return { ok: false, error: 'Invalid pagination token.' };
    }
    if (categories.length > 1) {
      return {
        ok: false,
        error: 'Pagination is supported when searching a single category at a time.',
      };
    }
    pageToken = trimmedToken;
  }

  const rawLang = typeof body.languageCode === 'string' ? body.languageCode.trim() : 'en';
  const languageCode = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,4})?$/.test(rawLang) ? rawLang : 'en';

  return {
    ok: true,
    value: { city, categories, pageSize, pageToken, languageCode },
  };
}

export function buildPlacesTextQuery(city: string, category: LocationCategoryId): string {
  const cfg = LOCATION_CATEGORY_MAP[category];
  return `${cfg.queryLabel} in ${city}`;
}

export function deduplicatePlaces(places: LocationBusinessRecord[]): LocationBusinessRecord[] {
  const seen = new Set<string>();
  const unique: LocationBusinessRecord[] = [];
  for (const place of places) {
    if (!place.id || seen.has(place.id)) continue;
    seen.add(place.id);
    unique.push(place);
  }
  return unique;
}

export function normalizeWebsiteKey(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    const path = parsed.pathname.replace(/\/+$/, '').toLowerCase();
    return `${host}${path}`;
  } catch {
    return trimmed
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .replace(/\/+$/, '')
      .toLowerCase();
  }
}

export function toBusinessRow(place: LocationBusinessRecord): LocationBusinessRow {
  return {
    ...place,
    enrichmentStatus: place.websiteUri ? 'idle' : 'no-website',
  };
}

export function mergeEnrichmentIntoRows(
  rows: LocationBusinessRow[],
  targetWebsiteKey: string,
  update: {
    status: PlaceEnrichmentStatus;
    result?: ScrapeResult;
    error?: string;
  }
): LocationBusinessRow[] {
  return rows.map((row) => {
    if (!row.websiteUri) return row;
    if (normalizeWebsiteKey(row.websiteUri) !== targetWebsiteKey) return row;
    return {
      ...row,
      enrichmentStatus: update.status,
      enrichmentResult: update.result ?? row.enrichmentResult,
      enrichmentError: update.error,
    };
  });
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Exports ONLY public contacts extracted directly from each business's own website
 * (keyed by Google Place ID reference and website domain). Does not bulk-export
 * non-Place-ID Google Maps Platform content such as addresses, ratings, or listing titles.
 */
export function buildLocationWebsiteContactsCsv(rows: LocationBusinessRow[]): string {
  const out: string[][] = [
    [
      'Place ID Reference',
      'Website Domain',
      'Record Type',
      'Value',
      'Platform / Source',
      'Source URL',
    ],
  ];

  for (const row of rows) {
    const result = row.enrichmentResult;
    if (!result) continue;

    for (const email of result.emails) {
      out.push([
        row.id,
        result.domain,
        'Email',
        email.value,
        email.platform ?? email.context,
        email.sourceUrl,
      ]);
    }
    for (const phone of result.phones) {
      out.push([
        row.id,
        result.domain,
        'Website Phone',
        phone.normalized || phone.raw,
        phone.platform ?? phone.method,
        phone.sourceUrl,
      ]);
    }
    for (const social of result.socials) {
      out.push([
        row.id,
        result.domain,
        'Social Profile',
        social.url,
        social.platformLabel,
        social.sourceUrl,
      ]);
    }
  }

  return out.map((line) => line.map(escapeCsvCell).join(',')).join('\n');
}
