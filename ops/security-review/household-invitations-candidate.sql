-- Review candidate only. Do not deploy or register in migration journal before tests.
BEGIN;
DROP POLICY IF EXISTS "family members remove members" ON public.household_members;
CREATE POLICY "family members remove members" ON public.household_members FOR DELETE TO authenticated
USING (user_id <> auth.uid() AND EXISTS (
 SELECT 1 FROM public.households h WHERE h.id = household_id
 AND h.created_by = auth.uid() AND h.plan = 'famille'
));
CREATE OR REPLACE FUNCTION public.guard_household_member_removal()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE owner_id uuid;
BEGIN
 SELECT created_by INTO owner_id FROM public.households WHERE id = OLD.household_id FOR UPDATE;
 IF NOT FOUND THEN RETURN OLD; END IF;
 IF auth.uid() IS NOT NULL AND OLD.user_id = owner_id THEN
   RAISE EXCEPTION 'owner_removal_forbidden';
 END IF;
 IF auth.uid() IS NOT NULL AND auth.uid() <> OLD.user_id AND auth.uid() <> owner_id THEN
   RAISE EXCEPTION 'owner_required';
 END IF;
 -- Rotate on departure; collision aborts the transaction rather than leaving old code valid.
 UPDATE public.households SET invite_code = upper(replace(gen_random_uuid()::text, '-', ''))
 WHERE id = OLD.household_id;
 UPDATE public.household_invitations SET status = 'revoked'
 WHERE household_id = OLD.household_id AND status = 'pending';
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.guard_household_member_removal() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_household_member_removal ON public.household_members;
CREATE TRIGGER guard_household_member_removal BEFORE DELETE ON public.household_members
FOR EACH ROW EXECUTE FUNCTION public.guard_household_member_removal();
-- Serialize code acceptance with code rotation.
CREATE OR REPLACE FUNCTION public.join_household(_code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE hid uuid;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
 SELECT id INTO hid FROM public.households WHERE invite_code = upper(trim(_code)) FOR UPDATE;
 IF hid IS NULL THEN RAISE EXCEPTION 'code invalide'; END IF;
 INSERT INTO public.household_members(household_id,user_id,email,display_name)
 VALUES (hid,auth.uid(),auth.jwt()->>'email',split_part(coalesce(auth.jwt()->>'email',''),'@',1))
 ON CONFLICT DO NOTHING;
 UPDATE public.items SET household_id = hid WHERE user_id = auth.uid() AND household_id IS NULL;
 RETURN hid;
END $$;
REVOKE ALL ON FUNCTION public.join_household(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_household(text) TO authenticated;
-- Serialize token acceptance with household removal and invitation revocation.
CREATE OR REPLACE FUNCTION public.accept_household_invitation(_token uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $
DECLARE invitation public.household_invitations%ROWTYPE;
DECLARE hid uuid;
DECLARE verified_email text;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
 SELECT email INTO verified_email FROM auth.users
 WHERE id = auth.uid() AND email_confirmed_at IS NOT NULL;
 IF verified_email IS NULL OR trim(verified_email) = '' THEN
   RAISE EXCEPTION 'email_not_verified';
 END IF;
 SELECT household_id INTO hid FROM public.household_invitations WHERE token = _token;
 IF hid IS NULL THEN RAISE EXCEPTION 'invitation_invalide'; END IF;
 PERFORM 1 FROM public.households WHERE id = hid AND plan = 'famille' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'invitation_invalide'; END IF;
 SELECT * INTO invitation FROM public.household_invitations
 WHERE token = _token AND household_id = hid AND status = 'pending'
 AND expires_at > clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'invitation_invalide'; END IF;
 IF lower(trim(invitation.email)) <> lower(trim(verified_email)) THEN
   RAISE EXCEPTION 'email_different';
 END IF;
 IF NOT public.is_household_member(hid, invitation.invited_by) THEN
   RAISE EXCEPTION 'invitation_invalide';
 END IF;
 INSERT INTO public.household_members(household_id,user_id,email,display_name)
 VALUES (hid,auth.uid(),verified_email,split_part(verified_email,'@',1))
 ON CONFLICT DO NOTHING;
 UPDATE public.items SET household_id = hid WHERE user_id = auth.uid() AND household_id IS NULL;
 UPDATE public.household_invitations SET status = 'accepted', accepted_by = auth.uid()
 WHERE id = invitation.id;
 RETURN hid;
END $;
REVOKE ALL ON FUNCTION public.accept_household_invitation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_household_invitation(uuid) TO authenticated;

-- Restrict direct invitation updates to owner, pending and unexpired rows.
REVOKE UPDATE ON public.household_invitations FROM authenticated;
GRANT UPDATE (last_sent_at, expires_at, status) ON public.household_invitations TO authenticated;
DROP POLICY IF EXISTS "family update invitations" ON public.household_invitations;
CREATE POLICY "family update invitations" ON public.household_invitations FOR UPDATE TO authenticated
USING (status = 'pending' AND expires_at > now() AND EXISTS (
 SELECT 1 FROM public.households h WHERE h.id = household_id
 AND h.created_by = auth.uid() AND h.plan = 'famille'
))
WITH CHECK (status IN ('pending','revoked') AND EXISTS (
 SELECT 1 FROM public.households h WHERE h.id = household_id
 AND h.created_by = auth.uid() AND h.plan = 'famille'
));
CREATE OR REPLACE FUNCTION public.guard_invitation_direct_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $
BEGIN
 IF current_user = 'authenticated' THEN
   IF OLD.status <> 'pending' OR OLD.expires_at <= clock_timestamp()
      OR NEW.status NOT IN ('pending','revoked') THEN
     RAISE EXCEPTION 'invitation_update_forbidden';
   END IF;
   IF NEW.expires_at IS DISTINCT FROM OLD.expires_at AND
      (NEW.expires_at <= clock_timestamp() OR NEW.expires_at > clock_timestamp() + interval '7 days') THEN
     RAISE EXCEPTION 'invitation_expiry_invalid';
   END IF;
 END IF;
 RETURN NEW;
END $;
DROP TRIGGER IF EXISTS guard_invitation_direct_update ON public.household_invitations;
CREATE TRIGGER guard_invitation_direct_update BEFORE UPDATE ON public.household_invitations
FOR EACH ROW EXECUTE FUNCTION public.guard_invitation_direct_update();

-- Restrict invitation creation to the owner and server-generated security fields.
REVOKE INSERT ON public.household_invitations FROM authenticated;
GRANT INSERT (household_id, email, invited_by, last_sent_at) ON public.household_invitations TO authenticated;
DROP POLICY IF EXISTS "family create invitations" ON public.household_invitations;
CREATE POLICY "family create invitations" ON public.household_invitations FOR INSERT TO authenticated
WITH CHECK (invited_by = auth.uid() AND status = 'pending' AND accepted_by IS NULL
 AND EXISTS (SELECT 1 FROM public.households h WHERE h.id = household_id
 AND h.created_by = auth.uid() AND h.plan = 'famille'));
CREATE OR REPLACE FUNCTION public.guard_invitation_creation()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $
BEGIN
 IF current_user = 'authenticated' THEN
   NEW.email := lower(trim(NEW.email));
   IF length(NEW.email) > 254 OR NEW.email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+-- Remaining review: direct household update grants, owner departure/account deletion,
-- code input length and owner-only invitation creation.
 THEN
     RAISE EXCEPTION 'invalid_invitation_email';
   END IF;
   NEW.token := gen_random_uuid();
   NEW.status := 'pending';
   NEW.accepted_by := NULL;
   NEW.created_at := clock_timestamp();
   NEW.expires_at := NEW.created_at + interval '7 days';
   NEW.last_sent_at := NULL;
 END IF;
 RETURN NEW;
END $;
DROP TRIGGER IF EXISTS guard_invitation_creation ON public.household_invitations;
CREATE TRIGGER guard_invitation_creation BEFORE INSERT ON public.household_invitations
FOR EACH ROW EXECUTE FUNCTION public.guard_invitation_creation();

COMMIT;
-- Remaining review: direct household update grants, owner departure/account deletion,
-- code input length and owner-only invitation creation.
