import type { RateLimitDecision } from './rate-limit';

export const PLACES_USER_RATE_LIMIT = 12;
export const PLACES_IP_RATE_LIMIT = 36;
export const PLACES_RATE_LIMIT_WINDOW_MS = 60_000;

type RateLimitChecker = (
  key: string,
  maxRequests: number,
  windowMs: number
) => Promise<RateLimitDecision>;

export async function checkPlacesSearchRateLimits(
  userId: string,
  clientIp: string,
  check: RateLimitChecker
): Promise<{ userLimit: RateLimitDecision; ipLimit: RateLimitDecision }> {
  const userLimit = await check(
    `places:user:${userId}`,
    PLACES_USER_RATE_LIMIT,
    PLACES_RATE_LIMIT_WINDOW_MS
  );
  const ipLimit = await check(
    `places:ip:${clientIp}`,
    PLACES_IP_RATE_LIMIT,
    PLACES_RATE_LIMIT_WINDOW_MS
  );
  return { userLimit, ipLimit };
}
