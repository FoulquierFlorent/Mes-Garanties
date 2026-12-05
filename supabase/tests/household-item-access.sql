BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(7);
INSERT INTO public.households(id,name,created_by) VALUES ('abcdef00-4141-4000-8000-000000000001','Test accès','abcdef00-4141-4000-8000-000000000002');
INSERT INTO public.household_members(household_id,user_id) VALUES
 ('abcdef00-4141-4000-8000-000000000001','abcdef00-4141-4000-8000-000000000002'),
 ('abcdef00-4141-4000-8000-000000000001','abcdef00-4141-4000-8000-000000000003');
INSERT INTO public.items(id,household_id,user_id,name,purchase_date) VALUES
 ('abcdef00-4141-4000-8000-000000000004','abcdef00-4141-4000-8000-000000000001','abcdef00-4141-4000-8000-000000000003','Objet du foyer',current_date),
 ('abcdef00-4141-4000-8000-000000000005',null,'abcdef00-4141-4000-8000-000000000003','Objet personnel',current_date);
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub='abcdef00-4141-4000-8000-000000000003';
SELECT is((SELECT count(*) FROM public.items WHERE id IN ('abcdef00-4141-4000-8000-000000000004','abcdef00-4141-4000-8000-000000000005')),2::bigint,'Current member sees household and personal item');
RESET ROLE;
DELETE FROM public.household_members WHERE household_id='abcdef00-4141-4000-8000-000000000001' AND user_id='abcdef00-4141-4000-8000-000000000003';
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.items WHERE id='abcdef00-4141-4000-8000-000000000004'),0::bigint,'Former member loses household access');
SELECT is(public.can_access_item('abcdef00-4141-4000-8000-000000000004',auth.uid()),false,'Private file access follows membership');
SELECT is((SELECT count(*) FROM public.items WHERE id='abcdef00-4141-4000-8000-000000000005'),1::bigint,'Personal item remains accessible');
SELECT is(public.can_access_item('abcdef00-4141-4000-8000-000000000005',auth.uid()),true,'Personal files remain accessible');
SET LOCAL request.jwt.claim.sub='abcdef00-4141-4000-8000-000000000002';
SELECT is((SELECT count(*) FROM public.items WHERE id='abcdef00-4141-4000-8000-000000000004'),1::bigint,'Other household member retains access');
SELECT is(public.can_access_item('abcdef00-4141-4000-8000-000000000004',auth.uid()),true,'Other member retains file access');
SELECT * FROM finish();
ROLLBACK;
