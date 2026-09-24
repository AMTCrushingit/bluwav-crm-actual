-- Pivotal CRM - Immediate RLS security hotfix (NOT EXECUTED)
--
-- Scope: single-tenant operational protection only.
-- This intentionally does not introduce tenant_id, change the Super Admin
-- portal, add tenant switching, or alter the task manager model.
--
-- Run only after reviewing the live policies and testing in a staging project.
-- Take a policy/grant snapshot before applying.

BEGIN;

-- 1. Activities: remove unrestricted public reads.
DROP POLICY IF EXISTS "Anyone can read activities" ON public.activities;
DROP POLICY IF EXISTS "activities_select_policy" ON public.activities;
CREATE POLICY "activities_select_owner_or_manager"
  ON public.activities
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR (SELECT role FROM public.profiles WHERE id = auth.uid())
       IN ('manager', 'admin', 'owner')
  );

-- 2. Profiles: remove unrestricted public reads while preserving team access
-- needed by the current manager/team UI.
DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
CREATE POLICY "profiles_select_own_or_manager"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = id
    OR (SELECT role FROM public.profiles WHERE id = auth.uid())
       IN ('manager', 'admin', 'owner')
  );

-- 3. Deals: replace unrestricted writes with ownership/elevated-role checks.
DROP POLICY IF EXISTS "deals_insert" ON public.deals;
DROP POLICY IF EXISTS "deals_update" ON public.deals;
DROP POLICY IF EXISTS "deals_delete" ON public.deals;

CREATE POLICY "deals_insert_owner_or_manager"
  ON public.deals
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = agent_id
    OR (SELECT role FROM public.profiles WHERE id = auth.uid())
       IN ('manager', 'admin', 'owner')
  );

CREATE POLICY "deals_update_owner_or_manager"
  ON public.deals
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = agent_id
    OR (SELECT role FROM public.profiles WHERE id = auth.uid())
       IN ('manager', 'admin', 'owner')
  )
  WITH CHECK (
    auth.uid() = agent_id
    OR (SELECT role FROM public.profiles WHERE id = auth.uid())
       IN ('manager', 'admin', 'owner')
  );

CREATE POLICY "deals_delete_owner_or_manager"
  ON public.deals
  FOR DELETE
  TO authenticated
  USING (
    auth.uid() = agent_id
    OR (SELECT role FROM public.profiles WHERE id = auth.uid())
       IN ('manager', 'admin', 'owner')
  );

COMMIT;

-- Post-apply verification must confirm:
-- * anon cannot read activities or profiles;
-- * employees can read/write only their permitted records;
-- * managers/admins/owners retain current single-tenant workflows;
-- * unauthenticated deal writes fail;
-- * existing Customers, Opportunities, Tasks, Activities, and dashboards work.
