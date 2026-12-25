import { auth } from '@/lib/auth/server';

export const runtime = 'nodejs';

const handlers = auth.handler();

function withPrivateCache<TArgs extends unknown[]>(
  handler: (...args: TArgs) => Promise<Response>
) {
  return async (...args: TArgs): Promise<Response> => {
    const response = await handler(...args);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  };
}

export const GET = withPrivateCache(handlers.GET);
export const POST = withPrivateCache(handlers.POST);
export const PUT = withPrivateCache(handlers.PUT);
export const DELETE = withPrivateCache(handlers.DELETE);
export const PATCH = withPrivateCache(handlers.PATCH);
