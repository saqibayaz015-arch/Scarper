import { NextRequest } from 'next/server';
import { getSafeDbErrorInfo, isDatabaseConfigured } from '@/lib/db';
import { deleteScrapeReport, isValidUuid } from '@/lib/db/repository';
import { getAuthenticatedUser } from '@/lib/auth/require-user';
import { privateJsonResponse } from '@/lib/http/private-response';
import { getPersonalWorkspaceId } from '@/lib/workspaces/get-personal-workspace-id';

export const runtime = 'nodejs';

function unauthorizedHistoryResponse() {
  return privateJsonResponse(
    { error: 'Authentication required.' },
    { status: 401 }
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
    return privateJsonResponse(
      { error: 'Invalid report ID.' },
      { status: 400 }
    );
  }

  if (!isDatabaseConfigured()) {
    return privateJsonResponse({ configured: false, deleted: false });
  }

  const workspaceId = await getPersonalWorkspaceId(user.id);
  if (!workspaceId) return privateJsonResponse({ error: 'Workspace is unavailable.' }, { status: 503 });

  try {
    const deleted = await deleteScrapeReport(id, user.id, workspaceId);
    if (!deleted) {
      return privateJsonResponse(
        { error: 'Report not found.' },
        { status: 404 }
      );
    }
    return privateJsonResponse({ configured: true, deleted: true });
  } catch (err) {
    console.error('Failed to delete report from Neon:', getSafeDbErrorInfo(err));
    return privateJsonResponse(
      { error: 'Could not delete report from the database.' },
      { status: 500 }
    );
  }
}
