-- Keep earlier interventions intact. One lock, one transaction, caller's RLS.
CREATE FUNCTION public.complete_maintenance_visit(
  _id uuid, _due date, _done date, _next date, _frequency integer,
  _paid numeric, _covered numeric, _provider text, _professional boolean,
  _parts text, _description text, _notes text
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  prior public.maintenance_entries%ROWTYPE;
  result uuid;
BEGIN
  IF auth.uid() IS NULL OR _done IS NULL OR NOT isfinite(_done)
     OR _done > (clock_timestamp() AT TIME ZONE 'Europe/Paris')::date
     OR (_next IS NOT NULL AND (_next <= _done OR NOT isfinite(_next)))
     OR (_frequency IS NOT NULL AND _frequency NOT BETWEEN 1 AND 120)
     OR _paid < 0 OR _covered < 0 OR _paid >= 'Infinity'::numeric OR _covered >= 'Infinity'::numeric
     OR round(_paid,2) <> _paid OR round(_covered,2) <> _covered THEN
    RAISE EXCEPTION 'invalid_visit';
  END IF;
  SELECT * INTO prior FROM public.maintenance_entries
    WHERE id = _id AND next_date = _due FOR UPDATE;
  IF NOT FOUND OR _done < prior.done_date THEN RAISE EXCEPTION 'visit_changed'; END IF;
  IF prior.done_date IS NULL THEN
    UPDATE public.maintenance_entries SET done_date = _done, next_date = _next,
      frequency_months = _frequency, amount = _paid, covered_amount = _covered,
      provider = _provider, by_professional = _professional, parts = _parts,
      description = _description, notes = _notes
      WHERE id = _id RETURNING id INTO result;
  ELSE
    UPDATE public.maintenance_entries SET next_date = NULL WHERE id = _id;
    IF NOT FOUND THEN RAISE EXCEPTION 'visit_changed'; END IF;
    INSERT INTO public.maintenance_entries
      (item_id, kind, title, done_date, next_date, frequency_months, amount,
       covered_amount, provider, by_professional, parts, description, notes)
    VALUES (prior.item_id, prior.kind, prior.title, _done, _next, _frequency,
       _paid, _covered, _provider, _professional, _parts, _description, _notes)
    RETURNING id INTO result;
  END IF;
  IF result IS NULL THEN RAISE EXCEPTION 'visit_changed'; END IF;
  RETURN result;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.complete_maintenance_visit(uuid,date,date,date,integer,numeric,numeric,text,boolean,text,text,text) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.complete_maintenance_visit(uuid,date,date,date,integer,numeric,numeric,text,boolean,text,text,text) TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.resolve_verified_store_checkout(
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
    AND (NOT had_unresolved_retry OR (
      _store = 'apple' AND NOT _terminal
      AND EXISTS (SELECT 1 FROM public.apple_household_entitlements verified
        WHERE verified.original_transaction_id = _transaction_key
          AND verified.household_id = _household_id AND verified.purchaser_id = _purchaser_id
          AND verified.active AND verified.expires_at > clock_timestamp())
    ))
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
