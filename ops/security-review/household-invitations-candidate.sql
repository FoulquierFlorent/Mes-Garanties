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
COMMIT;
-- Remaining review: direct household update grants, owner departure/account deletion,
-- invitation-token acceptance locking, code input length and owner-only invitation creation.
