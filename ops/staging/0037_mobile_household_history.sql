-- Preproduction only. Derived from the project's 0032 owner guards at a7aadd18.
-- No bulk code rotation or revocation of pending invitations. No data backfill.
BEGIN;
SET LOCAL lock_timeout = '4s';
CREATE SCHEMA mg_household_internal;
REVOKE ALL ON SCHEMA mg_household_internal FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA mg_household_internal TO authenticated;
-- A personal account may leave as a guest. An owner may remove a guest even
-- after a downgrade, but cannot leave through the ordinary membership API.
-- Account deletion continues to use the privileged service_role path.
ALTER POLICY "leave household" ON public.household_members
  USING (
    user_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.households h
                WHERE h.id = household_id AND h.created_by <> (SELECT auth.uid()))
    AND EXISTS (SELECT 1 FROM public.household_members other
                WHERE other.household_id = household_members.household_id
                  AND other.user_id <> (SELECT auth.uid()))
  );
ALTER POLICY "family members remove members" ON public.household_members
  USING (
    user_id <> (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.households h
                WHERE h.id = household_id AND h.created_by = (SELECT auth.uid()))
    AND public.is_household_member(household_id, (SELECT auth.uid()))
  );
-- The profile editor must never be able to move memberships or replace
-- their contact address. Membership creation goes through the join functions.
REVOKE INSERT, UPDATE ON public.household_members FROM PUBLIC, anon, authenticated;
GRANT UPDATE (display_name, color, email_alerts_enabled, email_alert_lead)
  ON public.household_members TO authenticated;
REVOKE UPDATE ON public.households FROM PUBLIC, anon, authenticated;
GRANT UPDATE (name) ON public.households TO authenticated;
-- The old client still selects invite_code. Withdraw direct access only after the new UI is live.
-- A stale client may not set a previous code or reassign a household.
REVOKE UPDATE (id, created_by, invite_code, plan)
  ON public.households FROM PUBLIC, anon, authenticated;
ALTER TABLE public.households ALTER COLUMN invite_code
  SET DEFAULT upper(left(replace(gen_random_uuid()::text, '-', ''), 12));
-- The owner alone can issue or revoke e-mail invitations. Revocation and
-- reading prior invitations stay available if the plan lapses.
ALTER POLICY "family read invitations" ON public.household_invitations
  USING (EXISTS (SELECT 1 FROM public.households h WHERE h.id = household_id
                 AND h.created_by = (SELECT auth.uid())
                 AND public.is_household_member(h.id, (SELECT auth.uid()))));
ALTER POLICY "family create invitations" ON public.household_invitations
  WITH CHECK (
    status = 'pending' AND invited_by = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.households h WHERE h.id = household_id
                AND h.created_by = (SELECT auth.uid())
                AND public.get_household_effective_plan(h.id) = 'famille')
  );
ALTER POLICY "family update invitations" ON public.household_invitations
  USING (
    status = 'pending'
    AND EXISTS (SELECT 1 FROM public.households h WHERE h.id = household_id
                AND h.created_by = (SELECT auth.uid())
                AND public.is_household_member(h.id, (SELECT auth.uid())))
  )
  WITH CHECK (
    status = 'revoked' OR (
      status = 'pending' AND expires_at > clock_timestamp() AND invited_by = (SELECT auth.uid())
      AND public.get_household_effective_plan(household_id) = 'famille'
    )
  );
REVOKE INSERT, UPDATE ON public.household_invitations FROM PUBLIC, anon, authenticated;
GRANT INSERT (household_id, email, invited_by, last_sent_at),
      UPDATE (last_sent_at, status)
  ON public.household_invitations TO authenticated;
-- Run in the same transaction as the departure, including account deletion.
-- An absent owner or unknown address makes all pending links unsafe.
CREATE FUNCTION mg_household_internal.retire_household_invites_after_departure()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  owner_id uuid;
BEGIN
  UPDATE public.households SET invite_code = DEFAULT
    WHERE id = OLD.household_id RETURNING created_by INTO owner_id;
  IF NOT FOUND THEN RETURN OLD; END IF; -- household deletion cascaded

  -- The household lock serializes two guests leaving an ownerless household.
  -- Recheck after waiting in case both passed the policy in older snapshots.
  IF current_setting('role') = 'authenticated' AND NOT EXISTS (
    SELECT 1 FROM public.household_members m WHERE m.household_id = OLD.household_id
  ) THEN
    RAISE EXCEPTION 'last_household_member' USING ERRCODE = '42501';
  END IF;

  UPDATE public.household_invitations i SET status = 'revoked'
  WHERE i.household_id = OLD.household_id AND i.status = 'pending'
    AND (owner_id = OLD.user_id OR i.invited_by = OLD.user_id
         OR nullif(btrim(OLD.email), '') IS NULL
         OR lower(btrim(i.email)) = lower(btrim(OLD.email))
         OR EXISTS (
           SELECT 1 FROM public.household_invitations used
           WHERE used.household_id = OLD.household_id AND used.accepted_by = OLD.user_id
             AND lower(btrim(used.email)) = lower(btrim(i.email))
         ));
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION mg_household_internal.retire_household_invites_after_departure()
  FROM PUBLIC, anon, authenticated;
CREATE TRIGGER household_member_departure
AFTER DELETE ON public.household_members
FOR EACH ROW EXECUTE FUNCTION mg_household_internal.retire_household_invites_after_departure();
-- Lock the household first so a join cannot validate a code and insert a
-- member after a concurrent removal has rotated that code.
-- Joining (by code or e-mail) never shares a guest's pre-existing inventory.
-- Creating one's own household retains its separate behavior.
CREATE FUNCTION mg_household_internal.join_household(_code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  h public.households%ROWTYPE;
  person uuid := auth.uid();
  address text := auth.jwt()->>'email';
BEGIN
  IF person IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  SELECT * INTO h FROM public.households WHERE invite_code = upper(btrim(_code)) FOR UPDATE;
  IF NOT FOUND OR NOT public.is_household_member(h.id, h.created_by) THEN
    RAISE EXCEPTION 'code invalide';
  END IF;
  INSERT INTO public.household_members(household_id, user_id, email, display_name)
    VALUES (h.id, person, address, split_part(coalesce(address,''), '@', 1))
    ON CONFLICT DO NOTHING;
  RETURN h.id;
END $$;
CREATE FUNCTION mg_household_internal.accept_household_invitation(_token uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  h public.households%ROWTYPE;
  invitation public.household_invitations%ROWTYPE;
  person uuid := auth.uid();
  address text;
BEGIN
  IF person IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  SELECT lower(btrim(u.email)) INTO address FROM auth.users u
    WHERE u.id = person AND u.email_confirmed_at IS NOT NULL FOR SHARE;
  IF nullif(address, '') IS NULL THEN RAISE EXCEPTION 'email_not_verified'; END IF;
  SELECT * INTO h FROM public.households
    WHERE id = (SELECT i.household_id FROM public.household_invitations i WHERE i.token = _token)
    FOR UPDATE;
  IF NOT FOUND OR NOT public.is_household_member(h.id, h.created_by)
     OR public.apple_effective_plan(h) IS DISTINCT FROM 'famille' THEN
    RAISE EXCEPTION 'invitation_invalide';
  END IF;
  -- Re-read under lock after any concurrent departure or revocation.
  SELECT * INTO invitation FROM public.household_invitations
    WHERE token = _token AND household_id = h.id AND invited_by = h.created_by
      AND status = 'pending' FOR UPDATE;
  IF NOT FOUND OR invitation.expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'invitation_invalide';
  END IF;
  IF nullif(btrim(address), '') IS NULL OR lower(btrim(invitation.email)) <> lower(btrim(address)) THEN
    RAISE EXCEPTION 'email_different';
  END IF;
  INSERT INTO public.household_members(household_id, user_id, email, display_name)
    VALUES (h.id, person, address, split_part(address, '@', 1))
    ON CONFLICT DO NOTHING;
  UPDATE public.household_invitations SET status = 'accepted', accepted_by = person WHERE id = invitation.id;
  RETURN h.id;
END $$;
-- Privileged routines have no public-schema entry point except these role-limited
-- invokers. They always use the authenticated caller’s identity.
CREATE FUNCTION mg_household_internal.owner_code(_household_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT invite_code FROM public.households
  WHERE id = _household_id AND created_by = (SELECT auth.uid())
    AND public.is_household_member(id, (SELECT auth.uid()))
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mg_household_internal FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION mg_household_internal.owner_code(uuid),
  mg_household_internal.join_household(text), mg_household_internal.accept_household_invitation(uuid)
  TO authenticated;

CREATE FUNCTION public.household_owner_code(_household_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT mg_household_internal.owner_code(_household_id)
$$;
REVOKE ALL ON FUNCTION public.household_owner_code(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.household_owner_code(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.join_household(_code text)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT mg_household_internal.join_household(_code)
$$;
CREATE OR REPLACE FUNCTION public.accept_household_invitation(_token uuid)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT mg_household_internal.accept_household_invitation(_token)
$$;

-- Updated clients require these names to fail closed on an older database.
-- Legacy clients using the original RPCs also receive the privacy fix.
CREATE FUNCTION public.join_household_private(_code text)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT public.join_household(_code)
$$;
CREATE FUNCTION public.accept_household_invitation_private(_token uuid)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT public.accept_household_invitation(_token)
$$;
REVOKE ALL ON FUNCTION public.join_household_private(text), public.accept_household_invitation_private(uuid)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.join_household_private(text), public.accept_household_invitation_private(uuid)
  TO authenticated;

-- Never extend an old invitation. A resend revokes it and creates a new token.
CREATE FUNCTION public.prepare_household_invitation()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  NEW.email := lower(btrim(NEW.email));
  IF length(NEW.email) > 254 OR NEW.email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN
    RAISE EXCEPTION 'invalid_invitation_email';
  END IF;
  NEW.token := gen_random_uuid();
  NEW.status := 'pending';
  NEW.accepted_by := NULL;
  NEW.created_at := clock_timestamp();
  NEW.expires_at := NEW.created_at + interval '7 days';
  NEW.last_sent_at := NULL;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.prepare_household_invitation() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER prepare_household_invitation BEFORE INSERT ON public.household_invitations
FOR EACH ROW EXECUTE FUNCTION public.prepare_household_invitation();
CREATE UNIQUE INDEX household_pending_address ON public.household_invitations
  (household_id, lower(btrim(email))) WHERE status = 'pending';
REVOKE ALL ON FUNCTION public.accept_household_invitation(uuid), public.join_household(text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_household_invitation(uuid), public.join_household(text)
  TO authenticated;

-- A previous intervention may also carry a pending reminder. Preserve its
-- original date, amounts, notes and parts even for legacy clients.
CREATE FUNCTION mg_household_internal.guard_maintenance_history()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF OLD.done_date IS NOT NULL AND NEW.done_date IS DISTINCT FROM OLD.done_date THEN
    RAISE EXCEPTION 'maintenance_history_readonly' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION mg_household_internal.guard_maintenance_history() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER preserve_maintenance_history BEFORE UPDATE OF done_date ON public.maintenance_entries
  FOR EACH ROW EXECUTE FUNCTION mg_household_internal.guard_maintenance_history();

-- A single row lock, plus the original dates, makes retries safe after a lost
-- network response. Repetition adds only a reminder, never a duplicate cost.
CREATE FUNCTION public.complete_maintenance_entry(
  _id uuid, _expected_next date, _expected_done date, _done date, _repeat boolean
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  item public.maintenance_entries%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR _done IS NULL OR NOT isfinite(_done)
     OR _expected_next IS NULL OR _repeat IS NULL THEN
    RETURN false;
  END IF;
  SELECT * INTO item FROM public.maintenance_entries
    WHERE id = _id AND next_date = _expected_next
      AND done_date IS NOT DISTINCT FROM _expected_done
    FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF _repeat AND (item.frequency_months IS NULL OR item.frequency_months NOT BETWEEN 1 AND 120) THEN
    RETURN false;
  END IF;
  UPDATE public.maintenance_entries
    SET next_date = NULL, done_date = coalesce(item.done_date, _done)
    WHERE id = item.id;
  IF NOT FOUND THEN RETURN false; END IF;
  IF item.done_date IS NOT NULL THEN
    INSERT INTO public.maintenance_entries
        (item_id, kind, title, provider, by_professional, frequency_months, done_date)
      VALUES (item.item_id, item.kind, item.title, item.provider,
              item.by_professional, item.frequency_months, _done);
  END IF;
  IF _repeat THEN
    INSERT INTO public.maintenance_entries
        (item_id, kind, title, provider, by_professional, frequency_months, next_date)
      VALUES (item.item_id, item.kind, item.title, item.provider, item.by_professional,
              item.frequency_months, (_done + make_interval(months => item.frequency_months))::date);
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.complete_maintenance_entry(uuid,date,date,date,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_maintenance_entry(uuid,date,date,date,boolean) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
