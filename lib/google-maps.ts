import {
  buildPlacesTextQuery,
  LOCATION_CATEGORY_MAP,
  type LocationBusinessRecord,
  type LocationCategoryId,
} from './location-types';

/**
 * Google Maps Platform Places API (New) — Text Search (New)
 * Doc: https://developers.google.com/maps/documentation/places/web-service/text-search?utm_campaign=gmp_mcp_codeassist_v1_aistudio
 */
const PLACES_SEARCH_TEXT_ENDPOINT = 'https://places.googleapis.com/v1/places:searchText';
const PLACES_REQUEST_TIMEOUT_MS = 12_000;

/** Required internal usage attribution identifier for AI Studio integrations. */
export const MAPS_ATTRIBUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';

/**
 * Minimal explicit field mask (no wildcard). Highest SKU tier is Enterprise
 * due to phone, websiteUri, rating, and userRatingCount.
 */
export const PLACES_TEXT_SEARCH_FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.location',
  'places.primaryTypeDisplayName',
  'places.businessStatus',
  'places.googleMapsUri',
  'places.internationalPhoneNumber',
  'places.nationalPhoneNumber',
  'places.websiteUri',
  'places.rating',
  'places.userRatingCount',
  'nextPageToken',
].join(',');

/**
 * Reads the Google Maps API key for server-side Places API (New) requests.
 * Supports an optional server-only GOOGLE_MAPS_API_KEY override for production deployments,
 * falling back to VITE_GOOGLE_MAPS_API_KEY (provisioned in AI Studio) or NEXT_PUBLIC_GOOGLE_MAPS_API_KEY.
 */
export function getServerMapsApiKey(env: Partial<NodeJS.ProcessEnv> = process.env): string {
  return (
    env.GOOGLE_MAPS_API_KEY?.trim() ||
    env.VITE_GOOGLE_MAPS_API_KEY?.trim() ||
    env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() ||
    ''
  );
}

/**
 * Reads the scoped browser-safe Google Maps JavaScript API key for @vis.gl/react-google-maps.
 * Intentionally excludes a separate server-only GOOGLE_MAPS_API_KEY when configured.
 */
export function getBrowserMapsApiKey(env: Partial<NodeJS.ProcessEnv> = process.env): string {
  return (
    env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() ||
    env.VITE_GOOGLE_MAPS_API_KEY?.trim() ||
    ''
  );
}

interface RawGooglePlace {
  id?: string;
  displayName?: { text?: string; languageCode?: string };
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  primaryTypeDisplayName?: { text?: string };
  businessStatus?: string;
  googleMapsUri?: string;
  internationalPhoneNumber?: string;
  nationalPhoneNumber?: string;
  websiteUri?: string;
  rating?: number;
  userRatingCount?: number;
}

interface RawPlacesSearchResponse {
  places?: RawGooglePlace[];
  nextPageToken?: string;
  error?: {
    code?: number;
    message?: string;
    status?: string;
    details?: Array<{ reason?: string }>;
  };
}

export type PlacesApiErrorKind =
  | 'quota'
  | 'referrer_blocked'
  | 'forbidden'
  | 'bad_request'
  | 'upstream';

export interface PlacesCategorySearchSuccess {
  ok: true;
  places: LocationBusinessRecord[];
  nextPageToken: string | null;
}

export interface PlacesCategorySearchFailure {
  ok: false;
  kind: PlacesApiErrorKind;
  status: number;
  message: string;
}

export type PlacesCategorySearchResult =
  | PlacesCategorySearchSuccess
  | PlacesCategorySearchFailure;

function normalizeHttpUri(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function mapRawGooglePlace(
  raw: RawGooglePlace,
  category: LocationCategoryId
): LocationBusinessRecord | null {
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const displayName = typeof raw.displayName?.text === 'string' ? raw.displayName.text.trim() : '';
  if (!id || !displayName) return null;

  const lat = raw.location?.latitude;
  const lng = raw.location?.longitude;
  const location =
    typeof lat === 'number' &&
    Number.isFinite(lat) &&
    typeof lng === 'number' &&
    Number.isFinite(lng)
      ? { lat, lng }
      : null;

  const phone =
    (typeof raw.internationalPhoneNumber === 'string' && raw.internationalPhoneNumber.trim()) ||
    (typeof raw.nationalPhoneNumber === 'string' && raw.nationalPhoneNumber.trim()) ||
    null;

  return {
    id,
    category,
    categoryLabel:
      (typeof raw.primaryTypeDisplayName?.text === 'string' &&
        raw.primaryTypeDisplayName.text.trim()) ||
      LOCATION_CATEGORY_MAP[category].shortLabel,
    displayName,
    formattedAddress:
      typeof raw.formattedAddress === 'string' ? raw.formattedAddress.trim() : '',
    phone,
    websiteUri: normalizeHttpUri(raw.websiteUri),
    googleMapsUri: normalizeHttpUri(raw.googleMapsUri),
    location,
    rating: typeof raw.rating === 'number' && Number.isFinite(raw.rating) ? raw.rating : null,
    userRatingCount:
      typeof raw.userRatingCount === 'number' && Number.isFinite(raw.userRatingCount)
        ? Math.trunc(raw.userRatingCount)
        : null,
    businessStatus: typeof raw.businessStatus === 'string' ? raw.businessStatus : null,
  };
}

export function classifyPlacesError(
  httpStatus: number,
  payload?: RawPlacesSearchResponse['error']
): PlacesCategorySearchFailure {
  const statusText = payload?.status ?? '';
  const reasons = (payload?.details ?? []).map((d) => d.reason ?? '').join(' ');
  const msgLower = `${payload?.message ?? ''} ${reasons}`.toLowerCase();

  if (
    httpStatus === 429 ||
    statusText === 'RESOURCE_EXHAUSTED' ||
    msgLower.includes('quota') ||
    msgLower.includes('rate limit')
  ) {
    return {
      ok: false,
      kind: 'quota',
      status: 429,
      message: 'Google Maps Platform quota reached. Please try again later.',
    };
  }

  if (
    msgLower.includes('api_key_http_referrer_blocked') ||
    msgLower.includes('referer') ||
    msgLower.includes('referrer')
  ) {
    return {
      ok: false,
      kind: 'referrer_blocked',
      status: 403,
      message: 'This Google Maps API key is restricted to browser referrers.',
    };
  }

  if (httpStatus === 403 || httpStatus === 401 || statusText === 'PERMISSION_DENIED') {
    return {
      ok: false,
      kind: 'forbidden',
      status: 403,
      message: 'Google Maps Places API (New) is not enabled or is restricted for the configured API key.',
    };
  }

  if (httpStatus === 400 || statusText === 'INVALID_ARGUMENT') {
    return {
      ok: false,
      kind: 'bad_request',
      status: 400,
      message: 'Google Maps could not process that location search. Try another city name.',
    };
  }

  return {
    ok: false,
    kind: 'upstream',
    status: 502,
    message: 'Unable to reach Google Maps Places right now. Please try again shortly.',
  };
}

/**
 * Executes a single live Places API (New) Text Search request without caching.
 * Never automatically retries 429, 403, or 400 responses.
 */
export async function searchPlacesForCategory(params: {
  apiKey: string;
  city: string;
  category: LocationCategoryId;
  pageSize: number;
  pageToken: string | null;
  languageCode: string;
}): Promise<PlacesCategorySearchResult> {
  const cfg = LOCATION_CATEGORY_MAP[params.category];
  const requestBody: Record<string, unknown> = {
    textQuery: buildPlacesTextQuery(params.city, params.category),
    includedType: cfg.includedType,
    strictTypeFiltering: false,
    pageSize: params.pageSize,
    languageCode: params.languageCode,
  };
  if (params.pageToken) {
    requestBody.pageToken = params.pageToken;
  }

  let response: Response;
  try {
    response = await fetch(PLACES_SEARCH_TEXT_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': params.apiKey,
        'X-Goog-FieldMask': PLACES_TEXT_SEARCH_FIELD_MASK,
        'X-Goog-Maps-Solution-ID': MAPS_ATTRIBUTION_ID,
      },
      body: JSON.stringify(requestBody),
      cache: 'no-store',
      signal: AbortSignal.timeout(PLACES_REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'TimeoutError';
    return {
      ok: false,
      kind: 'upstream',
      status: 504,
      message: isAbort
        ? 'Google Maps request timed out. Please try again.'
        : 'Network error while contacting Google Maps Places.',
    };
  }

  let data: RawPlacesSearchResponse = {};
  try {
    data = (await response.json()) as RawPlacesSearchResponse;
  } catch {
    if (!response.ok) {
      return classifyPlacesError(response.status);
    }
  }

  if (!response.ok) {
    return classifyPlacesError(response.status, data.error);
  }

  const rawPlaces = Array.isArray(data.places) ? data.places : [];
  const places: LocationBusinessRecord[] = [];
  for (const raw of rawPlaces) {
    const mapped = mapRawGooglePlace(raw, params.category);
    if (mapped) places.push(mapped);
  }

  return {
    ok: true,
    places,
    nextPageToken:
      typeof data.nextPageToken === 'string' && data.nextPageToken.trim().length > 0
        ? data.nextPageToken.trim()
        : null,
  };
}
