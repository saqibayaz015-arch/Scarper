import { NextRequest, NextResponse } from 'next/server';
import { getSafeDbErrorInfo, isDatabaseConfigured } from '@/lib/db';
import { deleteScrapeReport, isValidUuid } from '@/lib/db/repository';
import { getAuthenticatedUser, unauthorizedResponse } from '@/lib/auth/require-user';

export const runtime = 'nodejs';

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser();
  if (!user) return unauthorizedResponse();

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: 'Invalid report ID.' }, { status: 400 });
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.json({ configured: false, deleted: false });
  }

  try {
    const deleted = await deleteScrapeReport(id, user.id);
    if (!deleted) {
      return NextResponse.json({ error: 'Report not found.' }, { status: 404 });
    }
    return NextResponse.json({ configured: true, deleted: true });
  } catch (err) {
    console.error('Failed to delete report from Neon:', getSafeDbErrorInfo(err));
    return NextResponse.json(
      { error: 'Could not delete report from the database.' },
      { status: 500 }
    );
  }
}
