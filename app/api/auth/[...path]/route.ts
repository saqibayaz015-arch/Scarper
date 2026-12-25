import { auth } from '@/lib/auth/server';

export const runtime = 'nodejs';

const handlers = auth.handler();

function withPrivateCache<T extends (...args: Parameters<typeof handlers.GET>) => Promise<Response>>(handler: T) {
  return async (...args: Parameters<T>) => {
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
