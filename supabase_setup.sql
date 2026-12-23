-- ============================================================================
-- SARL MAGHREB INOX — Configuration Cloud Supabase (table mi_store)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.mi_store (
  k          TEXT PRIMARY KEY,
  v          JSONB NOT NULL,
  updated_by TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT ALL ON TABLE public.mi_store TO anon, authenticated;

ALTER TABLE public.mi_store ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mi_store_read_write" ON public.mi_store;
CREATE POLICY "mi_store_read_write"
  ON public.mi_store
  FOR ALL
  TO public
  USING (true)
  WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_mi_store_updated ON public.mi_store (updated_at DESC);

NOTIFY pgrst, 'reload schema';
