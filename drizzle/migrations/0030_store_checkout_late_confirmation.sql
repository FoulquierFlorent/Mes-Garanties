ALTER TABLE public.store_checkout_reservations
  ADD COLUMN opened_at timestamptz,
  ADD COLUMN resolved_at timestamptz,
  ADD COLUMN had_unresolved_retry boolean NOT NULL DEFAULT false;

-- The old schema cannot distinguish cancellation from timeout. Treat old rows as uncertain.
UPDATE public.store_checkout_reservations SET opened_at = reserved_until - interval '72 hours';
ALTER TABLE public.store_checkout_reservations ALTER COLUMN opened_at SET NOT NULL;

CREATE OR REPLACE FUNCTION public.reserve_store_checkout(_household_id uuid, _store text, _replacing boolean, _product text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  reservation uuid;
  requested_at timestamptz;
BEGIN
  IF _product IS NULL OR _product !~ '^(solo|famille|titane)\.(monthly|yearly)$' THEN
    RETURN NULL;
  END IF;

  PERFORM 1 FROM public.households WHERE id = _household_id AND created_by = auth.uid() FOR UPDATE;
  IF NOT FOUND OR NOT public.can_start_store_purchase(_household_id, _store, _replacing) THEN
    RETURN NULL;
  END IF;

  requested_at := clock_timestamp();
  INSERT INTO public.store_checkout_reservations AS held
    (household_id, purchaser_id, store, product, reservation_id, opened_at, reserved_until)
  VALUES (_household_id, auth.uid(), _store, _product, gen_random_uuid(), requested_at, requested_at + interval '72 hours')
  ON CONFLICT (household_id) DO UPDATE SET
    purchaser_id = EXCLUDED.purchaser_id,
    store = EXCLUDED.store,
    product = EXCLUDED.product,
    reservation_id = EXCLUDED.reservation_id,
    opened_at = EXCLUDED.opened_at,
    reserved_until = EXCLUDED.reserved_until,
    resolved_at = NULL,
    had_unresolved_retry = held.resolved_at IS NULL
  WHERE held.resolved_at IS NOT NULL OR (
    held.reserved_until <= requested_at
    AND held.purchaser_id = auth.uid()
    AND held.store = _store
    AND held.product = _product
  )
  RETURNING reservation_id INTO reservation;

  RETURN reservation;
END;
$$;

CREATE OR REPLACE FUNCTION public.finish_store_checkout(
  _household_id uuid, _purchaser_id uuid, _store text, _reservation_id uuid
)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
  UPDATE public.store_checkout_reservations
  SET reserved_until = clock_timestamp(),
      resolved_at = CASE WHEN NOT had_unresolved_retry THEN clock_timestamp() END
  WHERE household_id = _household_id AND purchaser_id = _purchaser_id
    AND store = _store AND reservation_id = _reservation_id AND resolved_at IS NULL
$$;

-- Older application versions cannot demonstrate that a purchase belongs to this attempt.
REVOKE EXECUTE ON FUNCTION public.reconcile_store_checkout(uuid, uuid, text, text) FROM service_role;

CREATE FUNCTION public.resolve_verified_store_checkout(
  _household_id uuid, _purchaser_id uuid, _store text, _product text,
  _transaction_key text, _purchased_at timestamptz, _terminal boolean, _reservation_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
  UPDATE public.store_checkout_reservations
  SET reserved_until = clock_timestamp(), resolved_at = clock_timestamp()
  WHERE household_id = _household_id AND purchaser_id = _purchaser_id
    AND store = _store AND product = _product AND resolved_at IS NULL
    AND NOT had_unresolved_retry
    AND (_reservation_id IS NULL OR reservation_id = _reservation_id)
    AND _purchased_at >= opened_at AND _purchased_at <= clock_timestamp()
    AND CASE _store
      WHEN 'apple' THEN EXISTS (
        SELECT 1 FROM public.apple_household_entitlements e
        WHERE e.original_transaction_id = _transaction_key
          AND e.household_id = _household_id AND e.purchaser_id = _purchaser_id
          AND e.plan = split_part(_product, '.', 1)
          AND (e.active AND e.expires_at > clock_timestamp() OR _terminal AND NOT e.active)
      )
      WHEN 'google' THEN EXISTS (
        SELECT 1 FROM public.google_play_household_entitlements e
        WHERE e.token_hash = _transaction_key
          AND e.household_id = _household_id AND e.purchaser_id = _purchaser_id
          AND e.plan = split_part(_product, '.', 1) AND NOT e.superseded
          AND (e.active AND e.expires_at > clock_timestamp() OR _terminal AND NOT e.active)
      )
      ELSE false
    END
$$;

REVOKE ALL ON FUNCTION public.resolve_verified_store_checkout(uuid, uuid, text, text, text, timestamptz, boolean, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_verified_store_checkout(uuid, uuid, text, text, text, timestamptz, boolean, uuid) TO service_role;

CREATE FUNCTION public.get_store_checkout_state(_household_id uuid)
RETURNS TABLE (unresolved_store text, billing_overlap boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT (
    SELECT r.store FROM public.store_checkout_reservations r
    WHERE r.household_id = h.id AND r.resolved_at IS NULL
  ),
  EXISTS (
    SELECT 1 FROM public.apple_household_entitlements a
    WHERE a.household_id = h.id AND a.purchaser_id = h.created_by
      AND a.active AND a.expires_at > statement_timestamp()
  ) AND EXISTS (
    SELECT 1 FROM public.google_play_household_entitlements g
    WHERE g.household_id = h.id AND g.purchaser_id = h.created_by
      AND g.active AND NOT g.superseded AND g.expires_at > statement_timestamp()
  )
  FROM public.households h
  WHERE h.id = _household_id AND h.created_by = auth.uid()
    AND public.is_household_member(h.id, auth.uid())
$$;

REVOKE ALL ON FUNCTION public.get_store_checkout_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_store_checkout_state(uuid) TO authenticated;
