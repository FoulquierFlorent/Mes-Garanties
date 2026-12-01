CREATE FUNCTION public.can_start_store_purchase(_household_id uuid, _store text, _replacing boolean)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT coalesce((
    SELECT
      h.plan = 'gratuit'
      AND NOT EXISTS (
        SELECT 1 FROM public.apple_household_entitlements e
        WHERE e.household_id = h.id AND e.purchaser_id = h.created_by
          AND e.active AND e.expires_at > statement_timestamp() AND _store = 'google'
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.google_play_household_entitlements e
        WHERE e.household_id = h.id AND e.purchaser_id = h.created_by
          AND e.active AND NOT e.superseded AND e.expires_at > statement_timestamp()
          AND (_store = 'apple' OR NOT _replacing)
      )
    FROM public.households h
    WHERE h.id = _household_id AND h.created_by = auth.uid()
      AND public.is_household_member(h.id, auth.uid())
      AND _store IN ('apple', 'google') AND _replacing IS NOT NULL
  ), false)
$$;

REVOKE ALL ON FUNCTION public.can_start_store_purchase(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_start_store_purchase(uuid, text, boolean) TO authenticated;
