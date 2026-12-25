CREATE TABLE IF NOT EXISTS monthly_usage (
  user_id text NOT NULL,
  period_start date NOT NULL,
  units_used integer NOT NULL DEFAULT 0 CHECK (units_used >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, period_start)
);

CREATE INDEX IF NOT EXISTS monthly_usage_period_start_idx
  ON monthly_usage (period_start);
