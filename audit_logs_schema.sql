-- ============================================================
-- BluWav CRM — Audit Logs Table
-- Run in Supabase SQL Editor
-- ============================================================

-- Create audit_logs table
CREATE TABLE IF NOT EXISTS audit_logs (
  id            UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id       UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  action        TEXT NOT NULL,
  entity_type   TEXT,
  entity_id     UUID,
  before        JSONB,
  after         JSONB,
  ip_address    TEXT,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

-- Index for fast user-based queries
CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id
  ON audit_logs(user_id);

-- Index for fast time-based queries
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
  ON audit_logs(created_at DESC);

-- Index for action-based queries
CREATE INDEX IF NOT EXISTS idx_audit_logs_action
  ON audit_logs(action);

-- ── ROW LEVEL SECURITY ──
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Managers and admins can see all audit logs
CREATE POLICY "Managers can view all audit logs"
  ON audit_logs FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('manager', 'admin', 'super_admin')
    )
  );

-- Salespersons can only see their own audit logs
CREATE POLICY "Salespersons can view own audit logs"
  ON audit_logs FOR SELECT
  USING (user_id = auth.uid());

-- Any authenticated user can insert their own audit logs
CREATE POLICY "Users can insert own audit logs"
  ON audit_logs FOR INSERT
  WITH CHECK (user_id = auth.uid());

-- No one can update or delete audit logs (immutable)
-- (no UPDATE or DELETE policies = blocked by default)

-- ── VERIFY ──
SELECT 
  table_name,
  column_name,
  data_type
FROM information_schema.columns
WHERE table_name = 'audit_logs'
ORDER BY ordinal_position;