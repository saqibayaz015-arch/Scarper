import { NextRequest, NextResponse } from 'next/server';
import { isAuthorizedDocsRequest } from '@/lib/docs-auth';
import { OPENAPI_SPEC } from '@/lib/openapi-spec';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  if (!isAuthorizedDocsRequest(req.headers)) {
    return NextResponse.json(
      { error: 'Authentication required to access the OpenAPI specification.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(OPENAPI_SPEC, {
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}
