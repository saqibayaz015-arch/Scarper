-- Add account ownership for private scrape history.
-- Existing rows remain NULL and are intentionally not exposed to new accounts.
ALTER TABLE scrape_reports
  ADD COLUMN IF NOT EXISTS user_id text;

CREATE INDEX IF NOT EXISTS scrape_reports_user_id_scraped_at_idx
  ON scrape_reports (user_id, scraped_at DESC);
