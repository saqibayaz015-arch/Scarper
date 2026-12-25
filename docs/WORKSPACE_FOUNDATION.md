# Workspace foundation decision

## Decision
- Neon Auth remains the source of truth for user identity.
- Scarper owns application workspace records in `public.workspaces` and membership records in `public.workspace_members`.
- Each authenticated user receives one personal workspace on their first authenticated app request.
- A user may belong to multiple team workspaces.
- Workspace roles are `owner`, `admin`, and `member`.
- Workspace owner membership is maintained by a database trigger.
- Workspace slugs are globally unique; personal workspaces are unique per owner.
- Existing scrape reports with NULL `user_id` remain unassigned. No ownership is inferred or backfilled.

## Workspace data isolation
- New single and batch scrape reports store the authenticated user's personal `workspace_id`.
- History listing, individual deletion, and clear-history operations require membership in the user's personal workspace and scope workspace-owned reports by that ID.
- Existing reports with a non-NULL `user_id` and NULL `workspace_id` remain visible only to that same user as a compatibility path.
- Reports with both `user_id` and `workspace_id` NULL remain unassigned and are not exposed through authenticated history.
- Child contacts, social profiles, and links are loaded only through report IDs selected by the workspace-scoped parent query.
- Monthly usage and rate-limit accounting remain user-scoped; workspace quota policy is not part of this change.

## Migration safety
- `0004_workspace_foundation.sql` and `0005_workspace_report_isolation.sql` have been tested on a separate Neon preview branch.
- The preview test verified that an owner resolves their personal workspace and a different user cannot resolve that workspace.
- Production Neon has not been migrated. Apply production migrations only after separate authorization.
- A real authenticated browser-session first-login test remains a runtime verification item; CI tests the auth fail-closed behavior.
