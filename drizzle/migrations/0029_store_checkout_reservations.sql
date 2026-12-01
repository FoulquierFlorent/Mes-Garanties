CREATE TABLE public.store_checkout_reservations (
  household_id uuid PRIMARY KEY REFERENCES public.households(id) ON DELETE CASCADE,
  purchaser_id uuid NOT NULL,
  store text NOT NULL CHECK (store IN ('apple', 'google')),
  product text NOT NULL,
  reservation_id uuid NOT NULL UNIQUE,
  reserved_until timestamptz NOT NULL
);

ALTER TABLE public.store_checkout_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_checkout_reservations FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.reserve_store_checkout(_household_id uuid, _store text, _replacing boolean, _product text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  reservation uuid;
BEGIN
  IF _product IS NULL OR _product !~ '^(solo|famille|titane)\.(monthly|yearly)$' THEN
    RETURN NULL;
  END IF;

  -- Same household lock as the Apple and Google entitlement writers.
  PERFORM 1 FROM public.households WHERE id = _household_id AND created_by = auth.uid() FOR UPDATE;
  IF NOT FOUND OR NOT public.can_start_store_purchase(_household_id, _store, _replacing) THEN
    RETURN NULL;
  END IF;

  -- Keep the checkout protected if a device closes before reporting its result.
  INSERT INTO public.store_checkout_reservations AS held
    (household_id, purchaser_id, store, product, reservation_id, reserved_until)
  VALUES (_household_id, auth.uid(), _store, _product, gen_random_uuid(), clock_timestamp() + interval '72 hours')
  ON CONFLICT (household_id) DO UPDATE SET
    purchaser_id = EXCLUDED.purchaser_id,
    store = EXCLUDED.store,
    product = EXCLUDED.product,
    reservation_id = EXCLUDED.reservation_id,
    reserved_until = EXCLUDED.reserved_until
  WHERE held.reserved_until <= clock_timestamp()
  RETURNING reservation_id INTO reservation;

  RETURN reservation;
END;
$$;

CREATE FUNCTION public.finish_store_checkout(
  _household_id uuid, _purchaser_id uuid, _store text, _reservation_id uuid
)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
  UPDATE public.store_checkout_reservations SET reserved_until = clock_timestamp()
  WHERE household_id = _household_id AND purchaser_id = _purchaser_id
    AND store = _store AND reservation_id = _reservation_id
    AND reserved_until > clock_timestamp()
$$;

REVOKE ALL ON FUNCTION public.reserve_store_checkout(uuid, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_store_checkout(uuid, text, boolean, text) TO authenticated;
REVOKE ALL ON FUNCTION public.finish_store_checkout(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_store_checkout(uuid, uuid, text, uuid) TO service_role;

CREATE FUNCTION public.reconcile_store_checkout(
  _household_id uuid, _purchaser_id uuid, _store text, _product text
)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
  UPDATE public.store_checkout_reservations SET reserved_until = clock_timestamp()
  WHERE household_id = _household_id AND purchaser_id = _purchaser_id
    AND store = _store AND product = _product
    AND reserved_until > clock_timestamp()
    AND CASE _store
      WHEN 'apple' THEN EXISTS (
        SELECT 1 FROM public.apple_household_entitlements e
        WHERE e.household_id = _household_id AND e.purchaser_id = _purchaser_id
          AND e.active AND e.expires_at > clock_timestamp() AND e.plan = split_part(_product, '.', 1)
      )
      WHEN 'google' THEN EXISTS (
        SELECT 1 FROM public.google_play_household_entitlements e
        WHERE e.household_id = _household_id AND e.purchaser_id = _purchaser_id
          AND e.active AND NOT e.superseded AND e.expires_at > clock_timestamp()
          AND e.plan = split_part(_product, '.', 1)
      )
      ELSE false
    END
$$;

REVOKE ALL ON FUNCTION public.reconcile_store_checkout(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_store_checkout(uuid, uuid, text, text) TO service_role;
