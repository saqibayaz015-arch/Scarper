import { NextResponse } from 'next/server';
import { getSafeDbErrorInfo } from '@/lib/db';
import { getAuthenticatedUser, unauthorizedResponse } from '@/lib/auth/require-user';
import { getMonthlyUsage } from '@/lib/usage-quota';

export const runtime = 'nodejs';

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return unauthorizedResponse();

  try {
    const usage = await getMonthlyUsage(user.id);
    return NextResponse.json(
      { usage },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Failed to read monthly usage:', getSafeDbErrorInfo(error));
    return NextResponse.json(
      { error: 'Usage information is temporarily unavailable.' },
      { status: 503, headers: { 'Retry-After': '30', 'Cache-Control': 'no-store' } }
    );
  }
}
