import { getSafeDbErrorInfo, isDatabaseConfigured } from '@/lib/db';
import { clearAllScrapeReports, listScrapeReports } from '@/lib/db/repository';
import { getAuthenticatedUser } from '@/lib/auth/require-user';
import { privateJsonResponse } from '@/lib/http/private-response';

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

  try {
    const items = await listScrapeReports(user.id, 25);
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

  try {
    const cleared = await clearAllScrapeReports(user.id);
    return privateJsonResponse({ configured: true, cleared });
  } catch (err) {
    console.error('Failed to clear scrape history in Neon:', getSafeDbErrorInfo(err));
    return privateJsonResponse(
      { error: 'Could not clear database history.' },
      { status: 500 }
    );
  }
}
