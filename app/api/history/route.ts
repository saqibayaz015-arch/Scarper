import { getSafeDbErrorInfo, isDatabaseConfigured } from '@/lib/db';
import { clearAllScrapeReports, listScrapeReports } from '@/lib/db/repository';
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

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return unauthorizedHistoryResponse();

  if (!isDatabaseConfigured()) {
    return privateJsonResponse({ configured: false, items: [] });
  }

  const workspaceId = await getPersonalWorkspaceId(user.id);
  if (!workspaceId) return privateJsonResponse({ error: 'Workspace is unavailable.' }, { status: 503 });

  try {
    const items = await listScrapeReports(user.id, workspaceId, 25);
    return privateJsonResponse({ configured: true, items: items ?? [] });
  } catch (err) {
    const info = getSafeDbErrorInfo(err);
    console.error('Failed to read scrape history from Neon:', info);
    return privateJsonResponse(
      { error: 'Could not load saved history from the database.' },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const user = await getAuthenticatedUser();
  if (!user) return unauthorizedHistoryResponse();

  if (!isDatabaseConfigured()) {
    return privateJsonResponse({ configured: false, cleared: false });
  }

  const workspaceId = await getPersonalWorkspaceId(user.id);
  if (!workspaceId) return privateJsonResponse({ error: 'Workspace is unavailable.' }, { status: 503 });

  try {
    const cleared = await clearAllScrapeReports(user.id, workspaceId);
    return privateJsonResponse({ configured: true, cleared });
  } catch (err) {
    console.error('Failed to clear scrape history in Neon:', getSafeDbErrorInfo(err));
    return privateJsonResponse(
      { error: 'Could not clear database history.' },
      { status: 500 }
    );
  }
}
