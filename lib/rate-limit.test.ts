import { NextRequest, NextResponse } from 'next/server';
import { mapWithConcurrency } from '@/lib/batch-utils';
import { getSafeDbErrorInfo } from '@/lib/db';
import { getServerMapsApiKey, searchPlacesForCategory } from '@/lib/google-maps';
import {
  deduplicatePlaces,
  validateLocationSearchInput,
  type LocationBusinessRecord,
  type LocationSearchPartialError,
} from '@/lib/location-types';
import { checkRateLimit, getClientIpFromHeaders } from '@/lib/rate-limit';
import { getAuthenticatedUser, unauthorizedResponse } from '@/lib/auth/require-user';

export const runtime = 'nodejs';
export const maxDuration = 30;

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

const CATEGORY_CONCURRENCY = 3;

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return unauthorizedResponse();

  const clientIp = getClientIpFromHeaders(req.headers);
  let userLimit;
  let ipLimit;
  try {
    userLimit = await checkRateLimit(`places:user:${user.id}`, 12, 60_000);
    ipLimit = await checkRateLimit(`places:ip:${clientIp}`, 36, 60_000);
  } catch (error) {
    console.error('Distributed rate limiter unavailable:', getSafeDbErrorInfo(error));
    return NextResponse.json(
      { error: 'Rate limiting is temporarily unavailable. Please try again shortly.' },
      { status: 503, headers: { ...NO_STORE_HEADERS, 'Retry-After': '30' } }
    );
  }
  if (!userLimit.allowed) {
    return NextResponse.json(
      { error: `Your account has reached the location-search limit. Please wait ${userLimit.retryAfterSec}s before trying again.` },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, 'Retry-After': String(userLimit.retryAfterSec) },
      }
    );
  }
  if (!ipLimit.allowed) {
    return NextResponse.json(
      { error: `Too many location searches from this network. Please wait ${ipLimit.retryAfterSec}s before trying again.` },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, 'Retry-After': String(ipLimit.retryAfterSec) },
      }
    );
  }

  const apiKey = getServerMapsApiKey();
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          'Google Maps API key is not configured yet. Enable Google Maps or add VITE_GOOGLE_MAPS_API_KEY in Settings -> Secrets.',
        code: 'MISSING_API_KEY',
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const validated = validateLocationSearchInput(body);
  if (!validated.ok) {
    return NextResponse.json(
      { error: validated.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { city, categories, pageSize, pageToken, languageCode } = validated.value;

  const outcomes = await mapWithConcurrency(
    categories,
    CATEGORY_CONCURRENCY,
    async (category) => ({
      category,
      result: await searchPlacesForCategory({
        apiKey,
        city,
        category,
        pageSize,
        pageToken: categories.length === 1 ? pageToken : null,
        languageCode,
      }),
    })
  );

  const combined: LocationBusinessRecord[] = [];
  const partialErrors: LocationSearchPartialError[] = [];
  let nextPageToken: string | null = null;
  let quotaExceeded = false;
  let referrerBlocked = false;
  let firstFailureStatus = 502;
  let firstFailureMessage = 'Unable to search Google Maps right now.';

  for (const { category, result } of outcomes) {
    if (result.ok) {
      combined.push(...result.places);
      if (categories.length === 1 && result.nextPageToken) {
        nextPageToken = result.nextPageToken;
      }
    } else {
      if (partialErrors.length === 0) {
        firstFailureStatus = result.status;
        firstFailureMessage = result.message;
      }
      if (result.kind === 'quota') quotaExceeded = true;
      if (result.kind === 'referrer_blocked') referrerBlocked = true;
      partialErrors.push({ category, message: result.message });
    }
  }

  if (combined.length === 0 && partialErrors.length === categories.length) {
    return NextResponse.json(
      {
        error: firstFailureMessage,
        quotaExceeded,
        code: referrerBlocked
          ? 'REFERRER_BLOCKED'
          : quotaExceeded
            ? 'QUOTA_EXCEEDED'
            : 'PLACES_ERROR',
      },
      { status: firstFailureStatus, headers: NO_STORE_HEADERS }
    );
  }

  const places = deduplicatePlaces(combined);

  return NextResponse.json(
    {
      city,
      categories,
      pageSize,
      places,
      nextPageToken,
      partialErrors,
      ...(quotaExceeded ? { quotaExceeded: true } : {}),
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

import { checkPlacesSearchRateLimits } from './places-rate-limit';

test('Places search applies independent per-user and per-IP limits', async () => {
  const calls: Array<[string, number, number]> = [];
  const check = async (key: string, maxRequests: number, windowMs: number) => {
    calls.push([key, maxRequests, windowMs]);
    return { allowed: true, retryAfterSec: 0 };
  };

  const result = await checkPlacesSearchRateLimits('user-123', '203.0.113.9', check);

  assert.deepEqual(calls, [
    ['places:user:user-123', 12, 60_000],
    ['places:ip:203.0.113.9', 36, 60_000],
  ]);
  assert.equal(result.userLimit.allowed, true);
  assert.equal(result.ipLimit.allowed, true);
});

test('Places search returns both independent rate-limit decisions', async () => {
  const check = async (key: string) => ({
    allowed: !key.startsWith('places:user:'),
    retryAfterSec: 17,
  });

  const result = await checkPlacesSearchRateLimits('blocked-user', '203.0.113.9', check);
  assert.deepEqual(result.userLimit, { allowed: false, retryAfterSec: 17 });
  assert.deepEqual(result.ipLimit, { allowed: true, retryAfterSec: 17 });
});
