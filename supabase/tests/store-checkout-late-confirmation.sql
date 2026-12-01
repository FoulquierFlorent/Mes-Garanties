BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(15);

INSERT INTO public.households (id, name, created_by)
SELECT ('00000000-0000-4000-8000-0000000000' || n)::uuid, 'Late checkout fixture', '00000000-0000-4000-8000-000000000049'
FROM unnest(ARRAY['40', '41', '42', '43']) n;
INSERT INTO public.household_members (household_id, user_id)
SELECT id, created_by FROM public.households WHERE created_by = '00000000-0000-4000-8000-000000000049';
SET LOCAL "request.jwt.claim.sub" = '00000000-0000-4000-8000-000000000049';

SELECT ok(public.reserve_store_checkout('00000000-0000-4000-8000-000000000040', 'apple', false, 'solo.monthly') IS NOT NULL,
  'Apple obtains a reservation');
SELECT ok(public.reserve_store_checkout('00000000-0000-4000-8000-000000000041', 'google', false, 'famille.yearly') IS NOT NULL,
  'Google obtains a reservation');
UPDATE public.store_checkout_reservations SET reserved_until = clock_timestamp() - interval '1 minute';
SELECT is(public.reserve_store_checkout('00000000-0000-4000-8000-000000000040', 'google', false, 'solo.monthly'),
  NULL::uuid, 'after 72 hours an unknown Apple transaction still blocks Google');
SELECT is(public.reserve_store_checkout('00000000-0000-4000-8000-000000000041', 'apple', false, 'solo.monthly'),
  NULL::uuid, 'after 72 hours an unknown Google transaction still blocks Apple');

SELECT public.record_apple_household_entitlement('00000000-0000-4000-8000-000000000040',
  '00000000-0000-4000-8000-000000000049', '400', 'solo', true, now()+interval '1 month', now(), now());
SELECT public.resolve_verified_store_checkout('00000000-0000-4000-8000-000000000040',
  '00000000-0000-4000-8000-000000000049', 'apple', 'solo.monthly', '400', now()-interval '1 day', false);
SELECT is((SELECT unresolved_store FROM public.get_store_checkout_state('00000000-0000-4000-8000-000000000040')),
  'apple', 'an older Apple transaction cannot settle a new attempt');
SELECT public.resolve_verified_store_checkout('00000000-0000-4000-8000-000000000040',
  '00000000-0000-4000-8000-000000000049', 'apple', 'solo.monthly', '400', clock_timestamp(), false);
SELECT is((SELECT unresolved_store FROM public.get_store_checkout_state('00000000-0000-4000-8000-000000000040')),
  NULL::text, 'a matching late Apple purchase settles the reservation');
SELECT is(public.reserve_store_checkout('00000000-0000-4000-8000-000000000040', 'google', false, 'solo.monthly'),
  NULL::uuid, 'recorded Apple rights take over the payment guard');

SELECT public.record_google_play_household_entitlement('00000000-0000-4000-8000-000000000041',
  '00000000-0000-4000-8000-000000000049', repeat('a',64), NULL, 'famille', false, clock_timestamp(), clock_timestamp());
SELECT public.resolve_verified_store_checkout('00000000-0000-4000-8000-000000000041',
  '00000000-0000-4000-8000-000000000049', 'google', 'famille.yearly', repeat('a',64), clock_timestamp(), false);
SELECT is((SELECT unresolved_store FROM public.get_store_checkout_state('00000000-0000-4000-8000-000000000041')),
  'google', 'an inactive transaction with no terminal outcome does not clear the guard');
SELECT public.resolve_verified_store_checkout('00000000-0000-4000-8000-000000000041',
  '00000000-0000-4000-8000-000000000049', 'google', 'famille.yearly', repeat('a',64), clock_timestamp(), true);
SELECT is((SELECT unresolved_store FROM public.get_store_checkout_state('00000000-0000-4000-8000-000000000041')),
  NULL::text, 'an authoritative terminal Google outcome settles the matching attempt');
SELECT ok(public.reserve_store_checkout('00000000-0000-4000-8000-000000000041', 'apple', false, 'solo.monthly') IS NOT NULL,
  'verified terminal outcome allows a switch to Apple');

CREATE TEMP TABLE original AS SELECT public.reserve_store_checkout(
  '00000000-0000-4000-8000-000000000042', 'apple', false, 'solo.monthly') AS id;
UPDATE public.store_checkout_reservations SET reserved_until = clock_timestamp() - interval '1 minute'
WHERE household_id = '00000000-0000-4000-8000-000000000042';
SELECT is(public.reserve_store_checkout('00000000-0000-4000-8000-000000000042', 'apple', false, 'famille.yearly'),
  NULL::uuid, 'cannot use another product to overwrite an unresolved attempt');
CREATE TEMP TABLE retry AS SELECT public.reserve_store_checkout(
  '00000000-0000-4000-8000-000000000042', 'apple', false, 'solo.monthly') AS id;
SELECT ok((SELECT id IS NOT NULL FROM retry), 'an expired attempt can be retried in its own store');
SELECT public.finish_store_checkout('00000000-0000-4000-8000-000000000042',
  '00000000-0000-4000-8000-000000000049', 'apple', (SELECT id FROM retry));
SELECT is(public.reserve_store_checkout('00000000-0000-4000-8000-000000000042', 'google', false, 'solo.monthly'),
  NULL::uuid, 'cancelling the retry does not erase the unresolved initial attempt');

SELECT public.record_apple_household_entitlement('00000000-0000-4000-8000-000000000043',
  '00000000-0000-4000-8000-000000000049', '430', 'solo', true, now()+interval '1 month', now(), now());
SELECT public.record_google_play_household_entitlement('00000000-0000-4000-8000-000000000043',
  '00000000-0000-4000-8000-000000000049', repeat('b',64), NULL, 'famille', true, now()+interval '1 month', now());
SELECT ok((SELECT billing_overlap FROM public.get_store_checkout_state('00000000-0000-4000-8000-000000000043')),
  'legacy or externally initiated duplicate subscriptions are visible to the owner');
SELECT is(public.get_household_effective_plan('00000000-0000-4000-8000-000000000043'),
  'famille', 'reporting a billing overlap does not remove paid rights');

SELECT * FROM finish();
ROLLBACK;
