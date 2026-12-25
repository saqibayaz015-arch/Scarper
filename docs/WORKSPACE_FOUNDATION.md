# Workspace foundation decision

## Decision
- Neon Auth remains the source of truth for user identity.
- Scarper owns application workspace records in `public.workspaces` and membership records in `public.workspace_members`.
- Every user receives one personal workspace when the signup/onboarding flow is implemented.
- A user may belong to multiple team workspaces.
- Workspace roles are `owner`, `admin`, and `member`.
- Workspace owner membership is maintained by a database trigger.
- Workspace slugs are globally unique; personal workspaces are unique per owner.
- Existing scrape reports with NULL `user_id` remain unassigned. No ownership is inferred or backfilled.

## Scope of this change
This change defines the data model and migration only. It does not yet change report queries, API authorization, quota accounting, or create workspaces for users. Those are later workspace-integration tasks.

## Migration safety
Apply migration `0004_workspace_foundation.sql` first to a Neon preview branch. Do not apply it to production until preview migration and schema checks pass.
