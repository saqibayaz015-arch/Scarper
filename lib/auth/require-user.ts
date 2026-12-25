import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth/server';

type SessionResult<T> = {
  data?: { user?: T | null } | null;
  error?: unknown;
};

export async function resolveAuthenticatedUser<T>(
  getSession: () => Promise<SessionResult<T>>
): Promise<T | null> {
  try {
    const { data, error } = await getSession();
    if (error || !data?.user) return null;
    return data.user;
  } catch (error) {
    console.error('Unable to verify Neon Auth session:', error);
    return null;
  }
}

export async function getAuthenticatedUser() {
  return resolveAuthenticatedUser(() => auth.getSession());
}

export function unauthorizedResponse() {
  return NextResponse.json(
    { error: 'Authentication required.' },
    { status: 401, headers: { 'Cache-Control': 'private, no-store' } }
  );
}
