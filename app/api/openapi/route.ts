import { NextRequest } from 'next/server';
import { privateJsonResponse } from '@/lib/http/private-response';
import { isAuthorizedDocsRequest } from '@/lib/docs-auth';
import { OPENAPI_SPEC } from '@/lib/openapi-spec';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  if (!isAuthorizedDocsRequest(req.headers)) {
    return privateJsonResponse(
      { error: 'Authentication required to access the OpenAPI specification.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return privateJsonResponse(OPENAPI_SPEC, {
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}
