import { and, eq } from 'drizzle-orm';
import { getDb } from '@/lib/db';
import { workspaces } from '@/lib/db/schema';

type WorkspaceIdentity = {
  id: string;
  name?: string | null;
  email?: string | null;
};

/**
 * Provision a user's personal workspace on their first authenticated app request.
 * Neon Auth remains the identity source of truth; the database trigger creates
 * the matching owner membership atomically with the workspace insert.
 */
export async function ensurePersonalWorkspace(user: WorkspaceIdentity): Promise<void> {
  const db = getDb();
  if (!db) return;

  const existing = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(and(eq(workspaces.ownerUserId, user.id), eq(workspaces.type, 'personal')))
    .limit(1);

  if (existing.length > 0) return;

  const displayName = user.name?.trim() || user.email?.split('@')[0]?.trim() || 'Personal Workspace';

  await db
    .insert(workspaces)
    .values({
      name: displayName,
      slug: `personal-${user.id}`,
      type: 'personal',
      ownerUserId: user.id,
    })
    .onConflictDoNothing();
}
