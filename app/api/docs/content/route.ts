import { NextRequest } from 'next/server';
import { privateJsonResponse } from '@/lib/http/private-response';
import { isAuthorizedDocsRequest } from '@/lib/docs-auth';
import { DOCS_ENDPOINT_CATALOG } from '@/lib/docs-catalog';
import { OPENAPI_SPEC } from '@/lib/openapi-spec';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  if (!isAuthorizedDocsRequest(req.headers)) {
    return privateJsonResponse(
      { error: 'Authentication required to view API documentation.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return privateJsonResponse(
    {
      endpoints: DOCS_ENDPOINT_CATALOG,
      openApiSpec: OPENAPI_SPEC,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
