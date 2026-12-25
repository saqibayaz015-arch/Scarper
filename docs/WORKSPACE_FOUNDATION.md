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

## Scope of this change
This change defines the data model, migration, and idempotent first-login personal workspace provisioning. It does not yet change report queries, API authorization, or quota accounting; those remain later workspace-integration tasks.

## Migration safety
Migration `0004_workspace_foundation.sql` has been tested on a separate Neon preview branch. Do not apply it to production until separately authorized.
