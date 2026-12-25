import { NextRequest } from 'next/server';
import { privateJsonResponse } from '@/lib/http/private-response';
import { extractBearerToken, revokeDocsSessionToken } from '@/lib/docs-auth';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const token = extractBearerToken(req.headers.get('authorization'));
  if (token) {
    revokeDocsSessionToken(token);
  }
  return privateJsonResponse({ locked: true }, { headers: { 'Cache-Control': 'no-store' } });
}
