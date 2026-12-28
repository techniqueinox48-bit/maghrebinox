-- ============================================================================
-- SARL MAGHREB INOX — Supabase PostgreSQL Schema & Security (RLS + Audit)
-- Architecture: Auth/Roles, Unified Stock, Production OF, Quality QCP/FNC,
--               Purchases (Achats), Clients/Orders, Movements & Safe Sync
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. PROFILES & ROLES (linked to Supabase Auth when enabled)
CREATE TABLE IF NOT EXISTS public.mi_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_uid UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  phone TEXT UNIQUE NOT NULL,
  username TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('adm','com','ach','mag','cq','op','cust')),
  label TEXT NOT NULL DEFAULT '',
  perms JSONB NOT NULL DEFAULT '[]'::jsonb,
  pw_hash TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  online BOOLEAN NOT NULL DEFAULT FALSE,
  last_seen TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. UNIFIED STOCK CATALOG (MP Bobines, Refendues, Tubes, Tôles, Consom, PDR, Outillage, Huiles)
CREATE TABLE IF NOT EXISTS public.mi_stock_items (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL CHECK (category IN ('bob','bref','tub','tpol','tol','tnc','con','pdr','out','hul')),
  ref TEXT NOT NULL,
  designation TEXT NOT NULL,
  nuance TEXT DEFAULT '',
  dimension TEXT DEFAULT '',
  thickness NUMERIC DEFAULT 0,
  qty NUMERIC NOT NULL DEFAULT 0,
  weight_kg NUMERIC NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'pcs',
  min_threshold NUMERIC DEFAULT 0,
  location TEXT DEFAULT '',
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. IMMUTABLE MOVEMENTS LEDGER (Stock IN / OUT / ADJUST linked to OF, CQ, Achats, BL)
CREATE TABLE IF NOT EXISTS public.mi_movements (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  ref TEXT NOT NULL,
  designation TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('IN','OUT','ADJ')),
  qty NUMERIC NOT NULL,
  unit TEXT NOT NULL DEFAULT 'kg',
  source TEXT NOT NULL DEFAULT 'STOCK',
  ref_doc TEXT DEFAULT '',
  note TEXT DEFAULT '',
  actor TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. PRODUCTION ORDERS (OF — FP 08-S)
CREATE TABLE IF NOT EXISTS public.mi_production_of (
  id TEXT PRIMARY KEY,
  prod_type TEXT NOT NULL DEFAULT 'tub',
  machine TEXT NOT NULL,
  operator TEXT DEFAULT '',
  designation TEXT NOT NULL,
  target_qty NUMERIC NOT NULL DEFAULT 0,
  mp_code TEXT DEFAULT '',
  mp_kg NUMERIC DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ATT_MP',
  priority TEXT NOT NULL DEFAULT 'Normale',
  consumables JSONB NOT NULL DEFAULT '[]'::jsonb,
  note TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. QUALITY CONTROLS, QCP & NON-CONFORMITIES (FP 10-SMQ)
CREATE TABLE IF NOT EXISTS public.mi_quality_controls (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('CQ','PF','MP','MP_OF','FNC','EQM')),
  plan_type TEXT NOT NULL DEFAULT 'TUB',
  of_id TEXT DEFAULT '',
  designation TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ATT_CQ',
  qcp_results JSONB NOT NULL DEFAULT '{}'::jsonb,
  report_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  inspector TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. PURCHASES & SUPPLIERS (Achats)
CREATE TABLE IF NOT EXISTS public.mi_purchases (
  id TEXT PRIMARY KEY,
  supplier TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'MP',
  ref TEXT DEFAULT '',
  designation TEXT NOT NULL,
  qty NUMERIC NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'kg',
  unit_price NUMERIC DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Commandé',
  order_date DATE NOT NULL DEFAULT CURRENT_DATE,
  received_date DATE,
  created_by TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. CLIENTS, PROFORMAS & ORDERS (FP 04-S Commercial)
CREATE TABLE IF NOT EXISTS public.mi_clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  address TEXT DEFAULT '',
  nif TEXT DEFAULT '',
  nic TEXT DEFAULT '',
  rc TEXT DEFAULT '',
  ai TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.mi_orders (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'BL',
  client_name TEXT NOT NULL,
  designation TEXT NOT NULL,
  qty TEXT DEFAULT '',
  weight_kg NUMERIC DEFAULT 0,
  amount_ttc NUMERIC DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'En cours',
  order_date TEXT DEFAULT '',
  delivery_date TEXT DEFAULT '',
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. REAL-TIME APP SYNC STORE WITH OPTIMISTIC VERSIONING + AUTOMATIC BACKUP HISTORY
CREATE TABLE IF NOT EXISTS public.mi_store (
  k TEXT PRIMARY KEY,
  v JSONB NOT NULL,
  version BIGINT NOT NULL DEFAULT 1,
  updated_by TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.mi_store_history (
  hist_id BIGSERIAL PRIMARY KEY,
  k TEXT NOT NULL,
  v JSONB NOT NULL,
  version BIGINT NOT NULL,
  updated_by TEXT DEFAULT '',
  archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Automatic backup trigger before any update/delete on mi_store (prevents data loss!)
CREATE OR REPLACE FUNCTION public.mi_archive_store_change()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.mi_store_history(k, v, version, updated_by)
  VALUES (OLD.k, OLD.v, OLD.version, OLD.updated_by);
  -- Keep last 30 snapshots per key
  DELETE FROM public.mi_store_history
  WHERE hist_id IN (
    SELECT hist_id FROM public.mi_store_history
    WHERE k = OLD.k
    ORDER BY archived_at DESC
    OFFSET 30
  );
  IF TG_OP = 'UPDATE' THEN
    NEW.version := COALESCE(OLD.version, 0) + 1;
    NEW.updated_at := NOW();
    RETURN NEW;
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_mi_store_archive ON public.mi_store;
CREATE TRIGGER trg_mi_store_archive
BEFORE UPDATE OR DELETE ON public.mi_store
FOR EACH ROW EXECUTE FUNCTION public.mi_archive_store_change();

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================
ALTER TABLE public.mi_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mi_stock_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mi_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mi_production_of ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mi_quality_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mi_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mi_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mi_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mi_store ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mi_store_history ENABLE ROW LEVEL SECURITY;

-- Helper: check if current Supabase authenticated user is Admin
CREATE OR REPLACE FUNCTION public.mi_is_admin()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.mi_profiles
    WHERE auth_uid = auth.uid() AND role = 'adm' AND active = TRUE
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- Authenticated policies (recommended production mode with Supabase Auth enabled)
DROP POLICY IF EXISTS "profiles_read_self_or_admin" ON public.mi_profiles;
CREATE POLICY "profiles_read_self_or_admin" ON public.mi_profiles
  FOR SELECT TO authenticated
  USING (auth_uid = auth.uid() OR public.mi_is_admin());

DROP POLICY IF EXISTS "profiles_admin_write" ON public.mi_profiles;
CREATE POLICY "profiles_admin_write" ON public.mi_profiles
  FOR ALL TO authenticated
  USING (public.mi_is_admin())
  WITH CHECK (public.mi_is_admin());

DROP POLICY IF EXISTS "auth_rw_stock" ON public.mi_stock_items;
CREATE POLICY "auth_rw_stock" ON public.mi_stock_items FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "auth_rw_mvt" ON public.mi_movements;
CREATE POLICY "auth_rw_mvt" ON public.mi_movements FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "auth_ins_mvt" ON public.mi_movements;
CREATE POLICY "auth_ins_mvt" ON public.mi_movements FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "auth_rw_of" ON public.mi_production_of;
CREATE POLICY "auth_rw_of" ON public.mi_production_of FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "auth_rw_qc" ON public.mi_quality_controls;
CREATE POLICY "auth_rw_qc" ON public.mi_quality_controls FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "auth_rw_ach" ON public.mi_purchases;
CREATE POLICY "auth_rw_ach" ON public.mi_purchases FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "auth_rw_clients" ON public.mi_clients;
CREATE POLICY "auth_rw_clients" ON public.mi_clients FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "auth_rw_orders" ON public.mi_orders;
CREATE POLICY "auth_rw_orders" ON public.mi_orders FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- App sync bridge policy (restrict history to read-only for authenticated admins;
-- keep mi_store accessible to authenticated users, or enable app-key mode if using custom login)
DROP POLICY IF EXISTS "mi_store_auth_rw" ON public.mi_store;
CREATE POLICY "mi_store_auth_rw" ON public.mi_store
  FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

-- Optional: uncomment ONLY if using app-level login without Supabase Auth email/password
-- CREATE POLICY "mi_store_anon_bridge" ON public.mi_store FOR ALL TO anon USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "mi_history_admin_read" ON public.mi_store_history;
CREATE POLICY "mi_history_admin_read" ON public.mi_store_history
  FOR SELECT TO authenticated
  USING (public.mi_is_admin());

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.mi_store TO anon, authenticated;
GRANT SELECT ON public.mi_store_history TO authenticated;
GRANT ALL ON public.mi_profiles, public.mi_stock_items, public.mi_movements,
  public.mi_production_of, public.mi_quality_controls, public.mi_purchases,
  public.mi_clients, public.mi_orders TO authenticated;

NOTIFY pgrst, 'reload schema';
