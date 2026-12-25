-- Workspace foundation: application-owned workspace and membership records.
-- Identity remains owned by Neon Auth; no legacy scrape data is backfilled.
CREATE TABLE IF NOT EXISTS public.workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL,
  type text NOT NULL DEFAULT 'personal' CHECK (type IN ('personal', 'team')),
  owner_user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS workspaces_slug_uidx
  ON public.workspaces (slug);
CREATE UNIQUE INDEX IF NOT EXISTS workspaces_personal_owner_uidx
  ON public.workspaces (owner_user_id) WHERE type = 'personal';
CREATE INDEX IF NOT EXISTS workspaces_owner_user_id_idx
  ON public.workspaces (owner_user_id);

CREATE TABLE IF NOT EXISTS public.workspace_members (
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS workspace_members_user_id_idx
  ON public.workspace_members (user_id);

-- Ensure every workspace owner is represented as an owner member.
CREATE OR REPLACE FUNCTION public.ensure_workspace_owner_membership()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.workspace_members (workspace_id, user_id, role)
  VALUES (NEW.id, NEW.owner_user_id, 'owner')
  ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = 'owner';
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS workspaces_owner_membership_trg ON public.workspaces;
CREATE TRIGGER workspaces_owner_membership_trg
AFTER INSERT OR UPDATE OF owner_user_id ON public.workspaces
FOR EACH ROW EXECUTE FUNCTION public.ensure_workspace_owner_membership();
