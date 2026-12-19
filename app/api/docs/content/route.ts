import { NextRequest, NextResponse } from 'next/server';
import { isAuthorizedDocsRequest } from '@/lib/docs-auth';
import { DOCS_ENDPOINT_CATALOG } from '@/lib/docs-catalog';
import { OPENAPI_SPEC } from '@/lib/openapi-spec';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  if (!isAuthorizedDocsRequest(req.headers)) {
    return NextResponse.json(
      { error: 'Authentication required to view API documentation.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    {
      endpoints: DOCS_ENDPOINT_CATALOG,
      openApiSpec: OPENAPI_SPEC,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
