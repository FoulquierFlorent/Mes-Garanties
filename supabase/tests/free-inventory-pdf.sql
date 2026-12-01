BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(6);

INSERT INTO public.households (id, name, created_by, plan) VALUES
  ('00000000-0000-4000-8000-000000000011', 'Free fixture', '00000000-0000-4000-8000-000000000012', 'gratuit'),
  ('00000000-0000-4000-8000-000000000013', 'Paid fixture', '00000000-0000-4000-8000-000000000012', 'solo');
INSERT INTO public.household_members (household_id, user_id) VALUES
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000012'),
  ('00000000-0000-4000-8000-000000000013', '00000000-0000-4000-8000-000000000012');

INSERT INTO public.free_inventory_pdf_usage (household_id, month_start)
VALUES ('00000000-0000-4000-8000-000000000011',
        (date_trunc('month', timezone('Europe/Paris', now())) - interval '1 month')::date);

SET LOCAL "request.jwt.claim.sub" = '00000000-0000-4000-8000-000000000012';
SELECT ok(public.claim_free_inventory_pdf('00000000-0000-4000-8000-000000000011'),
  'a claim last month does not block the first claim this month');
SELECT ok(NOT public.claim_free_inventory_pdf('00000000-0000-4000-8000-000000000011'),
  'only one export can be claimed for the same household in the same month');
SELECT throws_ok(
  $$SELECT public.claim_free_inventory_pdf('00000000-0000-4000-8000-000000000013')$$,
  '42501', 'free_plan_required', 'the free quota applies to free households only');

SET LOCAL "request.jwt.claim.sub" = '00000000-0000-4000-8000-000000000099';
SELECT throws_ok(
  $$SELECT public.claim_free_inventory_pdf('00000000-0000-4000-8000-000000000011')$$,
  '42501', 'household_membership_required', 'an unrelated user cannot consume another household quota');
SELECT ok(NOT has_table_privilege('authenticated', 'public.free_inventory_pdf_usage', 'INSERT, SELECT, UPDATE, DELETE'),
  'application users cannot modify or read quota entries directly');
SELECT ok(NOT has_function_privilege('anon', 'public.claim_free_inventory_pdf(uuid)', 'EXECUTE'),
  'anonymous requests cannot call the function');

SELECT * FROM finish();
ROLLBACK;
