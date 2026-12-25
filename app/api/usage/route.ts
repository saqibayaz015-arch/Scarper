import { getSafeDbErrorInfo } from '@/lib/db';
import { getAuthenticatedUser, unauthorizedResponse } from '@/lib/auth/require-user';
import { getMonthlyUsage } from '@/lib/usage-quota';
import { privateJsonResponse } from '@/lib/http/private-response';

export const runtime = 'nodejs';

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return unauthorizedResponse();

  try {
    const usage = await getMonthlyUsage(user.id);
    return privateJsonResponse({ usage });
  } catch (error) {
    console.error('Failed to read monthly usage:', getSafeDbErrorInfo(error));
    return privateJsonResponse(
      { error: 'Usage information is temporarily unavailable.' },
      { status: 503, headers: { 'Retry-After': '30' } }
    );
  }
}
