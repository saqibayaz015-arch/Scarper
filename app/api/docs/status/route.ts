import { NextRequest, NextResponse } from 'next/server';
import { getDocsAuthStatus, isAuthorizedDocsRequest } from '@/lib/docs-auth';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const { configured } = getDocsAuthStatus();
  const authenticated = configured && isAuthorizedDocsRequest(req.headers);
  return NextResponse.json(
    { configured, authenticated },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
