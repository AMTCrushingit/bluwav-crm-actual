-- ============================================================
-- BluWav CRM — CDSIA Lead Classification Migration
-- File: cdsia_leads_migration.sql
-- Apply in: Supabase SQL Editor (Dashboard → SQL Editor → New query)
-- ============================================================

-- ── Step 1: Add cdsia_converted column to contacts ───────────────────────────
-- Tracks whether an IH/CDSIA lead has been converted to a real opportunity.
-- Idempotent — safe to run multiple times.
ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS cdsia_converted BOOLEAN DEFAULT FALSE;

-- ── Step 2: Verify ───────────────────────────────────────────────────────────
SELECT column_name, data_type, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'contacts'
  AND column_name IN ('source_code', 'deal_value', 'cdsia_converted', 'job_title');

-- ── Step 3: Identify existing IH/CDSIA records ───────────────────────────────
-- Run this to see how many CDSIA records exist and their current values.
-- This is READ-ONLY — no data is changed.
SELECT
  id,
  full_name,
  business_name,
  source_code,
  status,
  deal_value,
  cdsia_converted,
  created_at
FROM public.contacts
WHERE source_code = 'IH'
ORDER BY created_at DESC;

-- ── Step 4: Count summary ────────────────────────────────────────────────────
SELECT
  COUNT(*) AS total_ih_records,
  COUNT(CASE WHEN cdsia_converted = TRUE THEN 1 END) AS already_converted,
  COUNT(CASE WHEN cdsia_converted IS FALSE OR cdsia_converted IS NULL THEN 1 END) AS unvalidated,
  SUM(deal_value) AS total_reported_project_value
FROM public.contacts
WHERE source_code = 'IH';

-- ── Rollback (if needed) ──────────────────────────────────────────────────────
-- ALTER TABLE public.contacts DROP COLUMN IF EXISTS cdsia_converted;
