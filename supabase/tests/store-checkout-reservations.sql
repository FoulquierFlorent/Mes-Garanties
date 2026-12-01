BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(12);

INSERT INTO public.households (id, name, created_by)
VALUES ('00000000-0000-4000-8000-000000000031', 'Checkout fixture',
        '00000000-0000-4000-8000-000000000032');
INSERT INTO public.household_members (household_id, user_id)
VALUES ('00000000-0000-4000-8000-000000000031', '00000000-0000-4000-8000-000000000032');

SET LOCAL "request.jwt.claim.sub" = '00000000-0000-4000-8000-000000000099';
SELECT is(public.reserve_store_checkout('00000000-0000-4000-8000-000000000031', 'apple', false, 'solo.monthly'),
  NULL::uuid, 'non-owner cannot reserve checkout');
SET LOCAL "request.jwt.claim.sub" = '00000000-0000-4000-8000-000000000032';

SELECT ok(public.reserve_store_checkout('00000000-0000-4000-8000-000000000031', 'apple', false, 'solo.monthly') IS NOT NULL,
  'Apple obtains the first reservation');
SELECT is(public.reserve_store_checkout('00000000-0000-4000-8000-000000000031', 'google', false, 'famille.yearly'),
  NULL::uuid, 'Google is blocked even before Apple rights are written');
SELECT is(public.reserve_store_checkout('00000000-0000-4000-8000-000000000031', 'apple', false, 'solo.monthly'),
  NULL::uuid, 'duplicate requests on the same store are blocked');

SELECT public.finish_store_checkout('00000000-0000-4000-8000-000000000031',
  '00000000-0000-4000-8000-000000000032', 'apple', '00000000-0000-4000-8000-000000000099');
SELECT ok((SELECT reserved_until > clock_timestamp() FROM public.store_checkout_reservations), 'wrong lease cannot cancel');

CREATE TEMP TABLE first_lease AS SELECT reservation_id FROM public.store_checkout_reservations;
SELECT public.finish_store_checkout('00000000-0000-4000-8000-000000000031',
  '00000000-0000-4000-8000-000000000032', 'apple', (SELECT reservation_id FROM first_lease));
SELECT ok(public.reserve_store_checkout('00000000-0000-4000-8000-000000000031', 'google', false, 'famille.yearly') IS NOT NULL,
  'a confirmed cancellation lets another store reserve');
SELECT public.finish_store_checkout('00000000-0000-4000-8000-000000000031',
  '00000000-0000-4000-8000-000000000032', 'apple', (SELECT reservation_id FROM first_lease));
SELECT ok((SELECT reserved_until > clock_timestamp() FROM public.store_checkout_reservations), 'late cancellation cannot release the new lease');

SELECT public.reconcile_store_checkout('00000000-0000-4000-8000-000000000031',
  '00000000-0000-4000-8000-000000000032', 'google', 'famille.yearly');
SELECT ok((SELECT reserved_until > clock_timestamp() FROM public.store_checkout_reservations), 'unrecorded purchase cannot reconcile the lease');

SELECT public.record_google_play_household_entitlement(
  '00000000-0000-4000-8000-000000000031', '00000000-0000-4000-8000-000000000032',
  repeat('c', 64), NULL, 'famille', true, now()+interval '1 month', now());
SELECT public.reconcile_store_checkout('00000000-0000-4000-8000-000000000031',
  '00000000-0000-4000-8000-000000000032', 'google', 'famille.monthly');
SELECT ok((SELECT reserved_until > clock_timestamp() FROM public.store_checkout_reservations), 'a different term cannot reconcile the lease');
SELECT public.reconcile_store_checkout('00000000-0000-4000-8000-000000000031',
  '00000000-0000-4000-8000-000000000032', 'google', 'famille.yearly');
SELECT ok((SELECT reserved_until <= clock_timestamp() FROM public.store_checkout_reservations), 'verified active purchase reconciles the lease');
SELECT is(public.reserve_store_checkout('00000000-0000-4000-8000-000000000031', 'apple', false, 'solo.monthly'),
  NULL::uuid, 'confirmed Google entitlement still blocks Apple');
SELECT ok(NOT has_table_privilege('authenticated', 'public.store_checkout_reservations', 'SELECT, INSERT, UPDATE, DELETE'),
  'clients cannot read or write reservation rows directly');

SELECT * FROM finish();
ROLLBACK;
