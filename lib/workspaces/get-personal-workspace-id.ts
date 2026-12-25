import { and, eq } from 'drizzle-orm';
import { getDb } from '@/lib/db';
import { workspaceMembers, workspaces } from '@/lib/db/schema';

/** Return the personal workspace only when the authenticated user is a member. */
export async function getPersonalWorkspaceId(userId: string): Promise<string | null> {
  if (!userId.trim()) return null;
  const db = getDb();
  if (!db) return null;

  try {
    const rows = await db
      .select({ id: workspaces.id })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(and(
        eq(workspaceMembers.userId, userId),
        eq(workspaces.type, 'personal'),
        eq(workspaces.ownerUserId, userId)
      ))
      .limit(1);

    return rows[0]?.id ?? null;
  } catch (error) {
    console.error('Unable to resolve personal workspace:', error);
    return null;
  }
}
