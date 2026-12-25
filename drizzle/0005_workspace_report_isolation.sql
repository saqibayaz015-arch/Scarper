-- Add workspace ownership to new scrape reports.
-- Existing reports are intentionally left unchanged; unassigned legacy rows stay unassigned.
ALTER TABLE public.scrape_reports
  ADD COLUMN IF NOT EXISTS workspace_id uuid
  REFERENCES public.workspaces(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS scrape_reports_workspace_id_scraped_at_idx
  ON public.scrape_reports (workspace_id, scraped_at DESC);
