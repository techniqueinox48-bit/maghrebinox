-- ============================================================================
-- SARL MAGHREB INOX — Schema Cloud compatible avec index_4.html
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.mi_store (
  k          TEXT PRIMARY KEY,
  v          JSONB NOT NULL,
  updated_by TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Droits d'acces pour l'API REST (PostgREST)
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT ALL ON TABLE public.mi_store TO anon, authenticated;

-- Securite RLS + politique lecture/ecriture pour l'application
ALTER TABLE public.mi_store ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mi_store_read_write" ON public.mi_store;
CREATE POLICY "mi_store_read_write"
  ON public.mi_store
  FOR ALL
  TO public
  USING (true)
  WITH CHECK (true);

-- Index sur l'horodatage pour accelerer pullCloud()
CREATE INDEX IF NOT EXISTS idx_mi_store_updated
  ON public.mi_store (updated_at DESC);

-- Rechargement immediat du schema PostgREST
NOTIFY pgrst, 'reload schema';