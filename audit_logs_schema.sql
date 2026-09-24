-- BluWav CRM - Audit log foundation
-- Why this migration is required:
-- The live Supabase project currently returns 404 for public.audit_logs.
-- The application already writes and reads this table for login, view access,
-- employee removal, and security actions, so the Access Log cannot work until
-- the table and its RLS policies exist.

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text,
  entity_id uuid,
  before jsonb,
  after jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
  ON public.audit_logs(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id
  ON public.audit_logs(user_id);

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audit_logs_select_own_or_manager" ON public.audit_logs;
CREATE POLICY "audit_logs_select_own_or_manager"
  ON public.audit_logs FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    OR (SELECT role FROM public.profiles WHERE id = auth.uid()) IN ('manager', 'admin', 'owner')
  );

DROP POLICY IF EXISTS "audit_logs_insert_own_or_manager" ON public.audit_logs;
CREATE POLICY "audit_logs_insert_own_or_manager"
  ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    OR (SELECT role FROM public.profiles WHERE id = auth.uid()) IN ('manager', 'admin', 'owner')
  );

-- Audit records are historical. There is intentionally no UPDATE or DELETE policy.
