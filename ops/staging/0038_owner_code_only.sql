-- Preproduction, after rollout of the client that uses household_owner_code.
-- All reads of household records now enumerate columns and omit invite_code.
BEGIN;
SET LOCAL lock_timeout = '4s';
DO $$
BEGIN
  IF to_regprocedure('public.household_owner_code(uuid)') IS NULL THEN
    RAISE EXCEPTION 'owner_code_missing';
  END IF;
END $$;
REVOKE SELECT ON public.households FROM PUBLIC, anon, authenticated;
REVOKE SELECT (invite_code) ON public.households FROM PUBLIC, anon, authenticated;
GRANT SELECT (id,name,created_by,created_at,plan) ON public.households TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
