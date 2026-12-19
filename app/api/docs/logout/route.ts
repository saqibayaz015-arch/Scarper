import { NextRequest, NextResponse } from 'next/server';
import { extractBearerToken, revokeDocsSessionToken } from '@/lib/docs-auth';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const token = extractBearerToken(req.headers.get('authorization'));
  if (token) {
    revokeDocsSessionToken(token);
  }
  return NextResponse.json({ locked: true }, { headers: { 'Cache-Control': 'no-store' } });
}
