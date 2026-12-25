import { NextRequest } from 'next/server';
import { privateJsonResponse } from '@/lib/http/private-response';
import { getDocsAuthStatus, isAuthorizedDocsRequest } from '@/lib/docs-auth';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const { configured } = getDocsAuthStatus();
  const authenticated = configured && isAuthorizedDocsRequest(req.headers);
  return privateJsonResponse(
    { configured, authenticated },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
