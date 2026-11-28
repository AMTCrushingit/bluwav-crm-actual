-- ============================================================
-- BluWav CRM — Multi-Contact People Migration
-- File: contact_people_migration.sql
-- Apply in: Supabase SQL Editor (Dashboard → SQL Editor → New query)
-- ============================================================

-- ── Step 1: Add job_title to existing contacts table ─────────────────────────
-- Idempotent — safe to run multiple times
ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS job_title TEXT DEFAULT NULL;

-- ── Step 2: Create contact_people child table ─────────────────────────────────
-- Each row is one person linked to a parent contacts record.
-- The parent contacts row continues to hold company-level fields.
-- Existing contacts are NOT migrated here automatically — they remain
-- accessible as Primary Contact via the backward-compat layer in the app.
CREATE TABLE IF NOT EXISTS public.contact_people (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id      UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  user_id         UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  first_name      TEXT NOT NULL,
  last_name       TEXT,
  job_title       TEXT,
  email           TEXT,
  phone           TEXT,
  contact_order   SMALLINT NOT NULL DEFAULT 1 CHECK (contact_order BETWEEN 1 AND 3),
  is_primary      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Step 3: Indexes ───────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_contact_people_contact_id
  ON public.contact_people(contact_id);

CREATE INDEX IF NOT EXISTS idx_contact_people_user_id
  ON public.contact_people(user_id);

CREATE INDEX IF NOT EXISTS idx_contact_people_email
  ON public.contact_people(email);

-- ── Step 4: Enforce max 3 people per contact ──────────────────────────────────
CREATE OR REPLACE FUNCTION public.check_contact_people_limit()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT COUNT(*) FROM public.contact_people
      WHERE contact_id = NEW.contact_id) >= 3 THEN
    RAISE EXCEPTION 'A contact record may have at most 3 people.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_contact_people_limit ON public.contact_people;
CREATE TRIGGER trg_contact_people_limit
  BEFORE INSERT ON public.contact_people
  FOR EACH ROW EXECUTE FUNCTION public.check_contact_people_limit();

-- ── Step 5: Auto-update updated_at ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_contact_people_updated_at ON public.contact_people;
CREATE TRIGGER trg_contact_people_updated_at
  BEFORE UPDATE ON public.contact_people
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ── Step 6: Enable RLS ────────────────────────────────────────────────────────
ALTER TABLE public.contact_people ENABLE ROW LEVEL SECURITY;

-- SELECT: user sees people linked to their own contacts; managers see all
DROP POLICY IF EXISTS "contact_people_select" ON public.contact_people;
CREATE POLICY "contact_people_select"
  ON public.contact_people FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR (SELECT role FROM public.profiles WHERE id = auth.uid())
       IN ('manager', 'admin', 'owner')
  );

-- INSERT: user can only insert people for their own contacts
DROP POLICY IF EXISTS "contact_people_insert" ON public.contact_people;
CREATE POLICY "contact_people_insert"
  ON public.contact_people FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    OR (SELECT role FROM public.profiles WHERE id = auth.uid())
       IN ('manager', 'admin', 'owner')
  );

-- UPDATE: same ownership rule
DROP POLICY IF EXISTS "contact_people_update" ON public.contact_people;
CREATE POLICY "contact_people_update"
  ON public.contact_people FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    OR (SELECT role FROM public.profiles WHERE id = auth.uid())
       IN ('manager', 'admin', 'owner')
  );

-- DELETE: same ownership rule
DROP POLICY IF EXISTS "contact_people_delete" ON public.contact_people;
CREATE POLICY "contact_people_delete"
  ON public.contact_people FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR (SELECT role FROM public.profiles WHERE id = auth.uid())
       IN ('manager', 'admin', 'owner')
  );

-- ── Step 7: Verification query ────────────────────────────────────────────────
-- Run this after applying to confirm success:
SELECT
  t.tablename,
  t.rowsecurity AS rls_enabled,
  COUNT(p.policyname) AS policy_count
FROM pg_tables t
LEFT JOIN pg_policies p
  ON p.schemaname = 'public' AND p.tablename = t.tablename
WHERE t.schemaname = 'public'
  AND t.tablename IN ('contacts', 'contact_people')
GROUP BY t.tablename, t.rowsecurity
ORDER BY t.tablename;

-- Also verify job_title column:
SELECT column_name, data_type, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'contacts'
  AND column_name = 'job_title';

-- ── Rollback (if needed) ──────────────────────────────────────────────────────
-- DROP TABLE IF EXISTS public.contact_people;
-- ALTER TABLE public.contacts DROP COLUMN IF EXISTS job_title;
