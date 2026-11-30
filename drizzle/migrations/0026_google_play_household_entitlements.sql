CREATE TABLE public.google_play_household_entitlements (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  purchaser_id uuid NOT NULL,
  plan text NOT NULL CHECK (plan IN ('solo', 'famille', 'titane')),
  active boolean NOT NULL,
  superseded boolean NOT NULL DEFAULT false,
  expires_at timestamptz,
  checked_at timestamptz NOT NULL
);
CREATE INDEX google_play_entitlements_household_active
  ON public.google_play_household_entitlements (household_id, expires_at) WHERE active AND NOT superseded;
ALTER TABLE public.google_play_household_entitlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.google_play_household_entitlements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.google_play_household_entitlements, public.apple_household_entitlements TO service_role;

-- Existing callers use this function for all household plan checks.
CREATE OR REPLACE FUNCTION public.apple_effective_plan(_household public.households)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT (ARRAY['gratuit', 'solo', 'famille', 'titane'])[greatest(
    array_position(ARRAY['gratuit', 'solo', 'famille', 'titane'], _household.plan),
    (
      SELECT max(array_position(ARRAY['gratuit', 'solo', 'famille', 'titane'], grant_row.plan))
      FROM (
        SELECT e.plan, e.purchaser_id FROM public.apple_household_entitlements e
          WHERE e.household_id = _household.id AND e.active AND e.expires_at > now()
        UNION ALL
        SELECT e.plan, e.purchaser_id FROM public.google_play_household_entitlements e
          WHERE e.household_id = _household.id AND e.active AND NOT e.superseded AND e.expires_at > now()
      ) grant_row
      WHERE grant_row.purchaser_id = _household.created_by
        AND public.is_household_member(_household.id, grant_row.purchaser_id)
    )
  )]
$$;

CREATE FUNCTION public.record_google_play_household_entitlement(
  _household_id uuid, _purchaser_id uuid, _token_hash text, _linked_hash text, _plan text,
  _active boolean, _expires_at timestamptz, _checked_at timestamptz
)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE household public.households%ROWTYPE;
BEGIN
  SELECT * INTO household FROM public.households h
    WHERE h.id = _household_id AND h.created_by = _purchaser_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_household_member(_household_id, _purchaser_id) THEN
    RAISE EXCEPTION 'google_play_household_owner_required' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.google_play_household_entitlements AS stored (
    token_hash, household_id, purchaser_id, plan, active, expires_at, checked_at
  ) VALUES (_token_hash, _household_id, _purchaser_id, _plan, _active, _expires_at, _checked_at)
  ON CONFLICT (token_hash) DO UPDATE SET plan = excluded.plan, active = excluded.active,
    expires_at = excluded.expires_at, checked_at = excluded.checked_at
  WHERE stored.household_id = excluded.household_id AND stored.purchaser_id = excluded.purchaser_id
    AND NOT stored.superseded AND excluded.checked_at > stored.checked_at;

  IF NOT EXISTS (
    SELECT 1 FROM public.google_play_household_entitlements
    WHERE token_hash = _token_hash AND household_id = _household_id AND purchaser_id = _purchaser_id
  ) THEN
    RAISE EXCEPTION 'google_play_purchase_already_linked' USING ERRCODE = '42501';
  END IF;

  IF _linked_hash IS NOT NULL AND _linked_hash <> _token_hash AND EXISTS (
    SELECT 1 FROM public.google_play_household_entitlements
    WHERE token_hash = _token_hash AND active AND NOT superseded AND expires_at > now()
  ) THEN
    -- A tombstone also prevents a replacement's old token from being added later.
    INSERT INTO public.google_play_household_entitlements AS stored (
      token_hash, household_id, purchaser_id, plan, active, superseded, checked_at
    ) VALUES (_linked_hash, _household_id, _purchaser_id, _plan, false, true, _checked_at)
    ON CONFLICT (token_hash) DO UPDATE SET superseded = true, active = false
    WHERE stored.household_id = excluded.household_id AND stored.purchaser_id = excluded.purchaser_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'google_play_linked_purchase_belongs_to_other_household' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN public.apple_effective_plan(household);
END $$;
REVOKE ALL ON FUNCTION public.record_google_play_household_entitlement(uuid, uuid, text, text, text, boolean, timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_google_play_household_entitlement(uuid, uuid, text, text, text, boolean, timestamptz, timestamptz)
  TO service_role;
