import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth/server';

export async function getAuthenticatedUser() {
  try {
    const { data, error } = await auth.getSession();
    if (error || !data?.user) return null;
    return data.user;
  } catch (error) {
    console.error('Unable to verify Neon Auth session:', error);
    return null;
  }
}

export function unauthorizedResponse() {
  return NextResponse.json(
    { error: 'Authentication required.' },
    { status: 401, headers: { 'Cache-Control': 'private, no-store' } }
  );
}
