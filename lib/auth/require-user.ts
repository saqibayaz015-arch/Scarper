import { auth } from '@/lib/auth/server';
import { ensurePersonalWorkspace } from '@/lib/workspaces/ensure-personal-workspace';
import { privateJsonResponse } from '@/lib/http/private-response';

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
  const user = await resolveAuthenticatedUser(() => auth.getSession());
  if (!user || typeof user !== 'object' || !('id' in user) || typeof user.id !== 'string') {
    return user;
  }

  try {
    const identity = {
      id: user.id,
      name: 'name' in user && typeof user.name === 'string' ? user.name : null,
      email: 'email' in user && typeof user.email === 'string' ? user.email : null,
    };
    await ensurePersonalWorkspace(identity);
  } catch (error) {
    console.error('Unable to provision personal workspace:', error);
  }

  return user;
}

export function unauthorizedResponse() {
  return privateJsonResponse(
    { error: 'Authentication required.' },
    { status: 401 }
  );
}
