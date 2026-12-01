BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(6);

INSERT INTO public.households (id, name, created_by)
VALUES ('00000000-0000-4000-8000-000000000001', 'Replacement fixture',
        '00000000-0000-4000-8000-000000000002');
INSERT INTO public.household_members (household_id, user_id)
VALUES ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002');

SELECT is(public.record_google_play_household_entitlement(
  '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002',
  repeat('a',64), NULL, 'solo', true, now()+interval '1 month', now()),
  'solo'::text, 'the original purchase grants Solo');
SELECT is(public.record_google_play_household_entitlement(
  '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002',
  repeat('b',64), repeat('a',64), 'famille', true, now()+interval '1 month', now()+interval '1 second'),
  'famille'::text, 'the linked new purchase grants Famille');
SELECT is((SELECT count(*) FROM public.google_play_household_entitlements
    WHERE household_id = '00000000-0000-4000-8000-000000000001' AND active AND NOT superseded),
  1::bigint, 'one purchase remains active');
SELECT is(public.record_google_play_household_entitlement(
  '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002',
  repeat('a',64), NULL, 'solo', true, now()+interval '1 month', now()+interval '2 seconds'),
  'famille'::text, 'restoring the superseded token does not restore its rights');
SELECT is(public.record_google_play_household_entitlement(
  '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002',
  repeat('b',64), repeat('a',64), 'famille', false, now(), now()+interval '3 seconds'),
  'gratuit'::text, 'revoking the replacement removes the paid rights');
SELECT ok(NOT has_table_privilege('authenticated', 'public.google_play_household_entitlements', 'SELECT'),
  'application users cannot read the entitlement token hashes directly');

SELECT * FROM finish();
ROLLBACK;
