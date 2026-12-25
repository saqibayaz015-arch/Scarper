import { NextRequest, NextResponse } from 'next/server';
import { getSafeDbErrorInfo, isDatabaseConfigured } from '@/lib/db';
import { deleteScrapeReport, isValidUuid } from '@/lib/db/repository';
import { getAuthenticatedUser } from '@/lib/auth/require-user';

export const runtime = 'nodejs';

const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store' };

function unauthorizedHistoryResponse() {
  return NextResponse.json(
    { error: 'Authentication required.' },
    { status: 401, headers: PRIVATE_HEADERS }
  );
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser();
  if (!user) return unauthorizedHistoryResponse();

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json(
      { error: 'Invalid report ID.' },
      { status: 400, headers: PRIVATE_HEADERS }
    );
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { configured: false, deleted: false },
      { headers: PRIVATE_HEADERS }
    );
  }

  try {
    const deleted = await deleteScrapeReport(id, user.id);
    if (!deleted) {
      return NextResponse.json(
        { error: 'Report not found.' },
        { status: 404, headers: PRIVATE_HEADERS }
      );
    }
    return NextResponse.json(
      { configured: true, deleted: true },
      { headers: PRIVATE_HEADERS }
    );
  } catch (err) {
    console.error('Failed to delete report from Neon:', getSafeDbErrorInfo(err));
    return NextResponse.json(
      { error: 'Could not delete report from the database.' },
      { status: 500, headers: PRIVATE_HEADERS }
    );
  }
}
