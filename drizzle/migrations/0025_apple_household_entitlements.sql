CREATE TABLE public.apple_household_entitlements (
  original_transaction_id text PRIMARY KEY CHECK (original_transaction_id ~ '^[0-9]{1,32}$'),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  purchaser_id uuid NOT NULL,
  plan text NOT NULL CHECK (plan IN ('solo', 'famille', 'titane')),
  active boolean NOT NULL,
  expires_at timestamptz NOT NULL,
  signed_at timestamptz NOT NULL,
  checked_at timestamptz NOT NULL
);

CREATE INDEX apple_entitlements_household_active
  ON public.apple_household_entitlements (household_id, expires_at) WHERE active;
ALTER TABLE public.apple_household_entitlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.apple_household_entitlements FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.apple_effective_plan(_household public.households)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT (ARRAY['gratuit', 'solo', 'famille', 'titane'])[greatest(
    array_position(ARRAY['gratuit', 'solo', 'famille', 'titane'], _household.plan),
    coalesce((
      SELECT max(array_position(ARRAY['gratuit', 'solo', 'famille', 'titane'], e.plan))
      FROM public.apple_household_entitlements e
      WHERE e.household_id = _household.id AND e.purchaser_id = _household.created_by
        AND e.active AND e.expires_at > now()
        AND public.is_household_member(_household.id, e.purchaser_id)
    ), 1)
  )]
$$;
REVOKE ALL ON FUNCTION public.apple_effective_plan(public.households) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.get_household_effective_plan(_household_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.apple_effective_plan(h)
  FROM public.households h
  WHERE h.id = _household_id AND public.is_household_member(h.id, auth.uid())
$$;
REVOKE ALL ON FUNCTION public.get_household_effective_plan(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_household_effective_plan(uuid) TO authenticated;

CREATE FUNCTION public.record_apple_household_entitlement(
  _household_id uuid, _purchaser_id uuid, _original_transaction_id text, _plan text,
  _active boolean, _expires_at timestamptz, _signed_at timestamptz, _checked_at timestamptz
)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE household public.households%ROWTYPE;
BEGIN
  SELECT * INTO household FROM public.households h
    WHERE h.id = _household_id AND h.created_by = _purchaser_id
    FOR UPDATE;
  IF NOT FOUND OR NOT public.is_household_member(_household_id, _purchaser_id) THEN
    RAISE EXCEPTION 'apple_household_owner_required' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.apple_household_entitlements AS stored (
    original_transaction_id, household_id, purchaser_id, plan, active, expires_at, signed_at, checked_at
  ) VALUES (
    _original_transaction_id, _household_id, _purchaser_id, _plan, _active, _expires_at, _signed_at, _checked_at
  )
  ON CONFLICT (original_transaction_id) DO UPDATE SET
    plan = excluded.plan, active = excluded.active, expires_at = excluded.expires_at,
    signed_at = excluded.signed_at, checked_at = excluded.checked_at
  WHERE stored.household_id = excluded.household_id AND stored.purchaser_id = excluded.purchaser_id
    AND (excluded.signed_at, excluded.checked_at) > (stored.signed_at, stored.checked_at);

  IF NOT EXISTS (
    SELECT 1 FROM public.apple_household_entitlements e
    WHERE e.original_transaction_id = _original_transaction_id
      AND e.household_id = _household_id AND e.purchaser_id = _purchaser_id
  ) THEN
    RAISE EXCEPTION 'apple_transaction_already_linked' USING ERRCODE = '42501';
  END IF;

  RETURN public.apple_effective_plan(household);
END $$;
REVOKE ALL ON FUNCTION public.record_apple_household_entitlement(uuid, uuid, text, text, boolean, timestamptz, timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_apple_household_entitlement(uuid, uuid, text, text, boolean, timestamptz, timestamptz, timestamptz)
  TO service_role;

CREATE OR REPLACE FUNCTION public.enforce_free_item_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _plan text; _count int;
BEGIN
  IF NEW.household_id IS NOT NULL THEN
    SELECT public.apple_effective_plan(h) INTO _plan FROM public.households h WHERE h.id = NEW.household_id;
    SELECT count(*) INTO _count FROM public.items WHERE household_id = NEW.household_id;
  ELSE
    _plan := 'gratuit';
    SELECT count(*) INTO _count FROM public.items WHERE household_id IS NULL AND user_id = NEW.user_id;
  END IF;
  IF coalesce(_plan, 'gratuit') = 'gratuit' AND _count >= 5 THEN
    RAISE EXCEPTION 'free_plan_limit' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

ALTER POLICY "family read invitations" ON public.household_invitations TO authenticated
  USING (public.is_household_member(household_id, auth.uid()) AND EXISTS (SELECT 1 FROM public.households h WHERE h.id = household_id AND public.get_household_effective_plan(h.id) = 'famille'));
ALTER POLICY "family create invitations" ON public.household_invitations TO authenticated
  WITH CHECK (invited_by = auth.uid() AND public.is_household_member(household_id, auth.uid()) AND EXISTS (SELECT 1 FROM public.households h WHERE h.id = household_id AND public.get_household_effective_plan(h.id) = 'famille'));
ALTER POLICY "family update invitations" ON public.household_invitations TO authenticated
  USING (public.is_household_member(household_id, auth.uid()) AND EXISTS (SELECT 1 FROM public.households h WHERE h.id = household_id AND public.get_household_effective_plan(h.id) = 'famille'))
  WITH CHECK (public.is_household_member(household_id, auth.uid()) AND EXISTS (SELECT 1 FROM public.households h WHERE h.id = household_id AND public.get_household_effective_plan(h.id) = 'famille'));

ALTER POLICY "family members remove members" ON public.household_members TO authenticated
  USING (user_id <> auth.uid() AND public.is_household_member(household_id, auth.uid()) AND EXISTS (SELECT 1 FROM public.households h WHERE h.id = household_id AND public.get_household_effective_plan(h.id) = 'famille'));

CREATE OR REPLACE FUNCTION public.enforce_family_item_attribution()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    IF NEW.household_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.households h WHERE h.id = NEW.household_id AND public.apple_effective_plan(h) = 'famille') THEN
      RAISE EXCEPTION 'family_plan_required';
    END IF;
    IF NOT public.is_household_member(NEW.household_id, NEW.user_id) THEN
      RAISE EXCEPTION 'member_required';
    END IF;
  END IF;
  RETURN NEW;
END $$;
