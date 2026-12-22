-- ============================================================================
-- SARL MAGHREB INOX — Configuration Base de Données Cloud (Supabase)
-- Copiez et exécutez ce script une seule fois dans : Supabase > SQL Editor
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.mi_store (
  k TEXT PRIMARY KEY,
  v JSONB NOT NULL,
  updated_by TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Activer la sécurité RLS et autoriser l'accès de l'application (clé anon)
ALTER TABLE public.mi_store ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mi_store_read_write" ON public.mi_store;
CREATE POLICY "mi_store_read_write"
  ON public.mi_store
  FOR ALL
  USING (true)
  WITH CHECK (true);

-- Index sur la date de mise à jour pour accélérer la synchronisation
CREATE INDEX IF NOT EXISTS idx_mi_store_updated ON public.mi_store (updated_at DESC);
