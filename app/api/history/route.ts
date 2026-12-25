import { NextResponse } from 'next/server';
import { getSafeDbErrorInfo, isDatabaseConfigured } from '@/lib/db';
import { clearAllScrapeReports, listScrapeReports } from '@/lib/db/repository';
import { getAuthenticatedUser } from '@/lib/auth/require-user';

export const runtime = 'nodejs';

const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store' };

function unauthorizedHistoryResponse() {
  return NextResponse.json(
    { error: 'Authentication required.' },
    { status: 401, headers: PRIVATE_HEADERS }
  );
}

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return unauthorizedHistoryResponse();

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { configured: false, items: [] },
      { headers: PRIVATE_HEADERS }
    );
  }

  try {
    const items = await listScrapeReports(user.id, 25);
    return NextResponse.json(
      { configured: true, items: items ?? [] },
      { headers: PRIVATE_HEADERS }
    );
  } catch (err) {
    const info = getSafeDbErrorInfo(err);
    console.error('Failed to read scrape history from Neon:', info);
    return NextResponse.json(
      { error: 'Could not load saved history from the database.' },
      { status: 500, headers: PRIVATE_HEADERS }
    );
  }
}

export async function DELETE() {
  const user = await getAuthenticatedUser();
  if (!user) return unauthorizedHistoryResponse();

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { configured: false, cleared: false },
      { headers: PRIVATE_HEADERS }
    );
  }

  try {
    const cleared = await clearAllScrapeReports(user.id);
    return NextResponse.json(
      { configured: true, cleared },
      { headers: PRIVATE_HEADERS }
    );
  } catch (err) {
    console.error('Failed to clear scrape history in Neon:', getSafeDbErrorInfo(err));
    return NextResponse.json(
      { error: 'Could not clear database history.' },
      { status: 500, headers: PRIVATE_HEADERS }
    );
  }
}
