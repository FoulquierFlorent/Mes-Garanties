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
--> statement-breakpoint
ALTER POLICY "family members remove members" ON public.household_members
  USING (
    user_id <> (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.households h
                WHERE h.id = household_id AND h.created_by = (SELECT auth.uid()))
    AND public.is_household_member(household_id, (SELECT auth.uid()))
  );
--> statement-breakpoint
-- The profile editor must never be able to move memberships or replace
-- their contact address. Membership creation goes through the join functions.
REVOKE INSERT, UPDATE ON public.household_members FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT UPDATE (display_name, color, email_alerts_enabled, email_alert_lead)
  ON public.household_members TO authenticated;
--> statement-breakpoint
REVOKE UPDATE ON public.households FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT UPDATE (name) ON public.households TO authenticated;
--> statement-breakpoint
-- The code is still selectable by current members for compatibility.
-- A stale client may not set a previous code or reassign a household.
REVOKE UPDATE (id, created_by, invite_code, plan)
  ON public.households FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
ALTER TABLE public.households ALTER COLUMN invite_code
  SET DEFAULT upper(left(replace(gen_random_uuid()::text, '-', ''), 12));
--> statement-breakpoint
-- No trustworthy record of previous departures exists. Retire all pre-fix
-- codes and pending links once. Keep members and accepted/revoked history.
UPDATE public.households SET invite_code = DEFAULT;
--> statement-breakpoint
UPDATE public.household_invitations SET status = 'revoked' WHERE status = 'pending';
--> statement-breakpoint
-- The owner alone can issue or revoke e-mail invitations. Revocation and
-- reading prior invitations stay available if the plan lapses.
ALTER POLICY "family read invitations" ON public.household_invitations
  USING (EXISTS (SELECT 1 FROM public.households h WHERE h.id = household_id
                 AND h.created_by = (SELECT auth.uid())
                 AND public.is_household_member(h.id, (SELECT auth.uid()))));
--> statement-breakpoint
ALTER POLICY "family create invitations" ON public.household_invitations
  WITH CHECK (
    status = 'pending' AND invited_by = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.households h WHERE h.id = household_id
                AND h.created_by = (SELECT auth.uid())
                AND public.get_household_effective_plan(h.id) = 'famille')
  );
--> statement-breakpoint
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
--> statement-breakpoint
REVOKE INSERT, UPDATE ON public.household_invitations FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT INSERT (household_id, email, invited_by, last_sent_at),
      UPDATE (last_sent_at, status)
  ON public.household_invitations TO authenticated;
--> statement-breakpoint
-- Run in the same transaction as the departure, including account deletion.
-- An absent owner or unknown address makes all pending links unsafe.
CREATE FUNCTION public.retire_household_invites_after_departure()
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
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.retire_household_invites_after_departure()
  FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER household_member_departure
AFTER DELETE ON public.household_members
FOR EACH ROW EXECUTE FUNCTION public.retire_household_invites_after_departure();
--> statement-breakpoint
-- Lock the household first so a join cannot validate a code and insert a
-- member after a concurrent removal has rotated that code.
-- Joining (by code or e-mail) never shares a guest's pre-existing inventory.
-- Creating one's own household retains its separate behavior.
CREATE OR REPLACE FUNCTION public.join_household(_code text)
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
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.accept_household_invitation(_token uuid)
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
--> statement-breakpoint
-- Updated clients require these names to fail closed on an older database.
-- Legacy clients using the original RPCs also receive the privacy fix.
CREATE FUNCTION public.join_household_private(_code text)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT public.join_household(_code)
$$;
--> statement-breakpoint
CREATE FUNCTION public.accept_household_invitation_private(_token uuid)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT public.accept_household_invitation(_token)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.join_household_private(text), public.accept_household_invitation_private(uuid)
  FROM PUBLIC, anon, service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.join_household_private(text), public.accept_household_invitation_private(uuid)
  TO authenticated;

--> statement-breakpoint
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
--> statement-breakpoint
CREATE TRIGGER prepare_household_invitation BEFORE INSERT ON public.household_invitations
FOR EACH ROW EXECUTE FUNCTION public.prepare_household_invitation();
--> statement-breakpoint
CREATE UNIQUE INDEX household_pending_address ON public.household_invitations
  (household_id, lower(btrim(email))) WHERE status = 'pending';
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.accept_household_invitation(uuid), public.join_household(text)
  FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.accept_household_invitation(uuid), public.join_household(text)
  TO authenticated;
