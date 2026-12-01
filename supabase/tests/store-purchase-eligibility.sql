BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(10);

INSERT INTO public.households (id, name, created_by)
VALUES ('00000000-0000-4000-8000-000000000021', 'Store fixture',
        '00000000-0000-4000-8000-000000000022');
INSERT INTO public.household_members (household_id, user_id)
VALUES ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000022');
SET LOCAL "request.jwt.claim.sub" = '00000000-0000-4000-8000-000000000022';

SELECT ok(public.can_start_store_purchase('00000000-0000-4000-8000-000000000021', 'apple', false), 'a free owner may buy on Apple');
SELECT ok(public.can_start_store_purchase('00000000-0000-4000-8000-000000000021', 'google', false), 'a free owner may buy on Google');

INSERT INTO public.apple_household_entitlements VALUES (
  '123', '00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000022',
  'solo', true, now()+interval '1 month', now(), now()
);
SELECT ok(public.can_start_store_purchase('00000000-0000-4000-8000-000000000021', 'apple', false), 'Apple can change its own active subscription');
SELECT ok(NOT public.can_start_store_purchase('00000000-0000-4000-8000-000000000021', 'google', false), 'Apple rights block Google purchase');
SELECT ok(NOT public.can_start_store_purchase('00000000-0000-4000-8000-000000000021', 'google', true), 'Apple rights block even a Google replacement');

UPDATE public.apple_household_entitlements SET expires_at = now() - interval '1 day' WHERE original_transaction_id = '123';
INSERT INTO public.google_play_household_entitlements
  (token_hash, household_id, purchaser_id, plan, active, expires_at, checked_at)
VALUES (
  repeat('a',64), '00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000022',
  'solo', true, now()+interval '1 month', now()
);
SELECT ok(NOT public.can_start_store_purchase('00000000-0000-4000-8000-000000000021', 'apple', false), 'Google rights block Apple purchase');
SELECT ok(NOT public.can_start_store_purchase('00000000-0000-4000-8000-000000000021', 'google', false), 'a Google subscriber must request replacement');
SELECT ok(public.can_start_store_purchase('00000000-0000-4000-8000-000000000021', 'google', true), 'expired Apple rights do not block verified Google replacement');

UPDATE public.google_play_household_entitlements SET superseded = true WHERE token_hash = repeat('a',64);
SELECT ok(public.can_start_store_purchase('00000000-0000-4000-8000-000000000021', 'apple', false), 'a replaced Google token alone no longer blocks Apple');

SET LOCAL "request.jwt.claim.sub" = '00000000-0000-4000-8000-000000000099';
SELECT ok(NOT public.can_start_store_purchase('00000000-0000-4000-8000-000000000021', 'apple', false), 'a non-owner cannot check or purchase');

SELECT * FROM finish();
ROLLBACK;
