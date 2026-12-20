BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
GRANT USAGE ON SCHEMA extensions TO authenticated, service_role;
SELECT plan(64);

-- Synthetic accounts 1 (owner), 2 and 3 (guests), 4+ (invitees).
CREATE FUNCTION pg_temp.fixture_id(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
CREATE FUNCTION pg_temp.login(n integer) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  subject text := pg_temp.fixture_id(n)::text;
  address text := 'u' || n || '@example.invalid';
BEGIN
  PERFORM set_config('request.jwt.claim.sub', subject, true);
  PERFORM set_config('request.jwt.claim.email', address, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', subject, 'email', address)::text, true);
END $$;

INSERT INTO auth.users (id,email,email_confirmed_at)
  SELECT pg_temp.fixture_id(n), 'u'||n||'@example.invalid', now() FROM generate_series(1,8) n;

INSERT INTO public.households (id, name, created_by)
  VALUES (pg_temp.fixture_id(100), 'Shared', pg_temp.fixture_id(1)),
         (pg_temp.fixture_id(101), 'Personal', pg_temp.fixture_id(1));
INSERT INTO public.household_members (household_id, user_id, email)
  SELECT pg_temp.fixture_id(100), pg_temp.fixture_id(n), 'u' || n || '@example.invalid'
  FROM generate_series(1, 3) n;
INSERT INTO public.household_members (household_id, user_id, email)
  VALUES (pg_temp.fixture_id(101), pg_temp.fixture_id(1), 'u1@example.invalid');
INSERT INTO public.items (id, user_id, household_id, name, purchase_date)
  VALUES (pg_temp.fixture_id(200), pg_temp.fixture_id(2), pg_temp.fixture_id(100), 'Shared item', current_date);
INSERT INTO storage.buckets (id, name, public) VALUES ('receipts', 'receipts', false)
  ON CONFLICT (id) DO NOTHING;
-- Invitee 4 already owns another household with a separate document.
INSERT INTO public.households (id,name,created_by) VALUES (pg_temp.fixture_id(102),'Second',pg_temp.fixture_id(4));
INSERT INTO public.household_members (household_id,user_id,email) VALUES (pg_temp.fixture_id(102),pg_temp.fixture_id(4),'u4@example.invalid');
INSERT INTO public.items (id,user_id,household_id,name,purchase_date) VALUES (pg_temp.fixture_id(205),pg_temp.fixture_id(4),pg_temp.fixture_id(102),'Second item',current_date);
-- Simulate an invitation issued by a guest under the former rules.
INSERT INTO public.household_invitations (household_id, email, invited_by)
  VALUES (pg_temp.fixture_id(100), 'legacy@example.invalid', pg_temp.fixture_id(2));

SELECT is(public.record_apple_household_entitlement(pg_temp.fixture_id(100), pg_temp.fixture_id(1),
  '123456789', 'famille', true, now() + interval '1 month', now(), now()),
  'famille', 'an active Apple entitlement unlocks invitations');
SELECT ok(NOT has_function_privilege('anon', 'public.join_household_private(text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.accept_household_invitation_private(uuid)', 'EXECUTE'),
  'anonymous callers cannot invoke either privacy-preserving join RPC');

SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM pg_temp.login(1); END $$;
WITH removed AS (
  DELETE FROM public.household_members WHERE user_id = auth.uid() RETURNING user_id
)
SELECT is((SELECT count(*) FROM removed), 0::bigint, 'an owner cannot leave a shared or a personal household');
SELECT ok((SELECT invite_code ~ '^[0-9A-F]{12}$' FROM public.households WHERE id = pg_temp.fixture_id(100)),
  'a generated household code uses 12 uppercase hex characters');
DO $$ BEGIN
  PERFORM set_config('test.previous_code', (SELECT invite_code FROM public.households WHERE id = pg_temp.fixture_id(100)), true);
END $$;
WITH issued AS (
  INSERT INTO public.household_invitations (household_id, email, invited_by, last_sent_at)
    SELECT pg_temp.fixture_id(100), email, auth.uid(), NULL
    FROM unnest(ARRAY['U2@example.invalid', 'u4@example.invalid', 'u5@example.invalid', 'u6@example.invalid']) email
    RETURNING id, token
)
SELECT is((SELECT count(token) FROM issued), 4::bigint, 'owner can create invitations and receive their identifiers');
DO $$ BEGIN
  PERFORM set_config('test.redundant_link', (SELECT token::text FROM public.household_invitations WHERE email = 'u2@example.invalid'), true);
  PERFORM set_config('test.valid_link', (SELECT token::text FROM public.household_invitations WHERE email = 'u4@example.invalid'), true);
  PERFORM set_config('test.after_expiry', (SELECT token::text FROM public.household_invitations WHERE email = 'u5@example.invalid'), true);
  PERFORM set_config('test.expired_link', (SELECT token::text FROM public.household_invitations WHERE email = 'u6@example.invalid'), true);
END $$;
WITH sent AS (
  UPDATE public.household_invitations SET last_sent_at = now()
    WHERE email = 'u6@example.invalid' AND status = 'pending' RETURNING id
)
SELECT is((SELECT count(id) FROM sent), 1::bigint, 'owner can track or resend a pending invitation');

SELECT ok((SELECT bool_and(expires_at - created_at = interval '7 days' AND accepted_by IS NULL)
  FROM public.household_invitations WHERE invited_by = auth.uid()), 'server sets a seven-day lifetime');
SELECT ok(NOT has_column_privilege('authenticated','public.household_invitations','expires_at','UPDATE')
  AND NOT has_column_privilege('authenticated','public.household_invitations','token','INSERT'),
  'clients cannot choose the token or extend expiry');
SELECT throws_ok($$INSERT INTO public.household_invitations (household_id,email,invited_by)
 VALUES (pg_temp.fixture_id(100),'malformed',auth.uid())$$,'P0001','invalid_invitation_email','malformed address refused');
SELECT throws_ok($$INSERT INTO public.household_invitations (household_id,email,invited_by)
 VALUES (pg_temp.fixture_id(100),' U4@example.invalid ',auth.uid())$$,'23505',
 'duplicate key value violates unique constraint "household_pending_address"','only one pending link per recipient');
RESET ROLE;
UPDATE public.household_invitations SET expires_at = now() - interval '1 day' WHERE email = 'u6@example.invalid';
UPDATE auth.users SET email_confirmed_at = NULL WHERE id = pg_temp.fixture_id(4);
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM pg_temp.login(4); END $$;
SELECT throws_ok($$SELECT public.accept_household_invitation_private(current_setting('test.valid_link')::uuid)$$,
 'P0001','email_not_verified','unconfirmed account refused');
RESET ROLE;
UPDATE auth.users SET email_confirmed_at = now(),email = 'new@example.invalid' WHERE id = pg_temp.fixture_id(4);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.accept_household_invitation_private(current_setting('test.valid_link')::uuid)$$,
 'P0001','email_different','old session address cannot redeem a link');
RESET ROLE;
UPDATE auth.users SET email = 'u4@example.invalid' WHERE id = pg_temp.fixture_id(4);
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM pg_temp.login(2); END $$;
WITH removed AS (
  DELETE FROM public.household_members WHERE household_id = pg_temp.fixture_id(100)
    AND user_id IN (pg_temp.fixture_id(1), pg_temp.fixture_id(3)) RETURNING user_id
)
SELECT is((SELECT count(*) FROM removed), 0::bigint, 'a guest cannot remove the owner or another guest');
SELECT is(public.get_household_effective_plan(pg_temp.fixture_id(100)), 'famille', 'the Apple entitlement remains active');
SELECT is((SELECT count(*) FROM public.household_invitations), 0::bigint, 'a guest cannot enumerate invitations');
SELECT throws_ok(
  $$INSERT INTO public.household_invitations (household_id, email, invited_by)
    VALUES (pg_temp.fixture_id(100), 'extra@example.invalid', auth.uid())$$,
  '42501', 'new row violates row-level security policy for table "household_invitations"',
  'a guest cannot issue a new invitation');
SELECT ok(NOT has_column_privilege('public.household_members', 'household_id', 'UPDATE')
  AND NOT has_column_privilege('public.household_members', 'user_id', 'UPDATE')
  AND NOT has_column_privilege('public.household_members', 'email', 'UPDATE')
  AND NOT has_any_column_privilege('public.household_members', 'INSERT'),
  'clients cannot move, forge or relabel memberships');
SELECT ok(NOT has_column_privilege('public.households', 'created_by', 'UPDATE')
  AND NOT has_column_privilege('public.households', 'invite_code', 'UPDATE')
  AND NOT has_column_privilege('public.household_invitations', 'token', 'UPDATE')
  AND NOT has_column_privilege('public.household_invitations', 'email', 'UPDATE'),
  'clients cannot change ownership, reuse a code or redirect an invitation');
WITH edited AS (
  UPDATE public.household_members SET display_name = 'Alias', color = '#abcdef',
    email_alerts_enabled = false, email_alert_lead = '1w' WHERE household_id = pg_temp.fixture_id(100)
    RETURNING user_id
)
SELECT is((SELECT user_id FROM edited), auth.uid(), 'a member can still edit only their own profile');
SELECT ok(public.can_access_item(pg_temp.fixture_id(200), auth.uid()), 'guest can read the shared item before removal');

DO $$ BEGIN PERFORM pg_temp.login(1); END $$;
WITH removed AS (
  DELETE FROM public.household_members WHERE household_id = pg_temp.fixture_id(100)
    AND user_id = pg_temp.fixture_id(2) RETURNING user_id
)
SELECT is((SELECT user_id FROM removed), pg_temp.fixture_id(2), 'owner gets the removed guest identifier');
SELECT ok((SELECT invite_code <> current_setting('test.previous_code') FROM public.households WHERE id = pg_temp.fixture_id(100)),
  'the shared code changes immediately on removal');
SELECT is((SELECT count(*) FROM public.household_invitations WHERE status = 'revoked'
  AND email IN ('u2@example.invalid', 'legacy@example.invalid')), 2::bigint,
  'pending links sent to or issued by the removed guest are revoked');
WITH reopened AS (
  UPDATE public.household_invitations SET status = 'pending' WHERE status = 'revoked' RETURNING id
)
SELECT is((SELECT count(*) FROM reopened), 0::bigint, 'even the owner cannot reopen a retired link');

DO $$ BEGIN PERFORM pg_temp.login(2); END $$;
SELECT is((SELECT count(*) FROM public.items WHERE id = pg_temp.fixture_id(200)), 0::bigint,
  'the removed guest loses even the household item attributed to them');
SELECT ok(NOT public.can_access_item(pg_temp.fixture_id(200), auth.uid()), 'attachment access is also lost');
SELECT is((SELECT count(*) FROM public.households WHERE id = pg_temp.fixture_id(100)), 0::bigint,
  'the new code is invisible to the removed guest');
SELECT throws_ok($$SELECT public.join_household(current_setting('test.previous_code'))$$,
  'P0001', 'code invalide', 'the old code cannot restore access');
SELECT throws_ok($$SELECT public.accept_household_invitation(current_setting('test.redundant_link')::uuid)$$,
  'P0001', 'invitation_invalide', 'a pre-removal email link cannot restore access');
SELECT throws_ok($$SELECT public.accept_household_invitation(current_setting('test.valid_link')::uuid)$$,
  'P0001', 'email_different', 'another invitee’s link is not transferable');
DO $$ BEGIN PERFORM pg_temp.login(6); END $$;
SELECT throws_ok($$SELECT public.accept_household_invitation(current_setting('test.expired_link')::uuid)$$,
  'P0001', 'invitation_invalide', 'an expired link is refused');
DO $$ BEGIN PERFORM pg_temp.login(4); END $$;
INSERT INTO public.items (id, name, purchase_date) VALUES (pg_temp.fixture_id(204), 'Private before email', current_date);
INSERT INTO storage.objects (bucket_id, name) VALUES ('receipts', pg_temp.fixture_id(204)::text || '/private.pdf');
SELECT is(public.accept_household_invitation_private(current_setting('test.valid_link')::uuid), pg_temp.fixture_id(100),
  'an unrelated owner-issued invitation remains valid');
SELECT is((SELECT count(*) FROM public.household_members WHERE user_id = auth.uid()),2::bigint,'email join retains the original household');
SELECT is((SELECT household_id FROM public.items WHERE id = pg_temp.fixture_id(205)),pg_temp.fixture_id(102),'joining does not move the other inventory');
SELECT ok((SELECT household_id IS NULL FROM public.items WHERE id = pg_temp.fixture_id(204)),
  'accepting an email invitation keeps previous items personal');
SELECT is((SELECT count(*) FROM storage.objects WHERE name = pg_temp.fixture_id(204)::text || '/private.pdf'),
  1::bigint, 'the invitee can still read their own receipt');
DO $$ BEGIN PERFORM pg_temp.login(1); END $$;
SELECT ok(NOT public.can_access_item(pg_temp.fixture_id(205),auth.uid()),'owner has no access to the second household document');
SELECT is((SELECT count(*) FROM public.items WHERE id = pg_temp.fixture_id(204)), 0::bigint,
  'the owner cannot read an email invitee’s personal item');
SELECT is((SELECT count(*) FROM storage.objects WHERE name = pg_temp.fixture_id(204)::text || '/private.pdf'),
  0::bigint, 'the owner cannot read an email invitee’s receipt');
DO $$ BEGIN PERFORM pg_temp.login(4); END $$;
SELECT throws_ok($$SELECT public.accept_household_invitation(current_setting('test.valid_link')::uuid)$$,
  'P0001', 'invitation_invalide', 'accepted links cannot be reused');
DO $$ BEGIN
  PERFORM set_config('test.before_leave', (SELECT invite_code FROM public.households WHERE id = pg_temp.fixture_id(100)), true);
END $$;
WITH removed AS (
  DELETE FROM public.household_members WHERE household_id = pg_temp.fixture_id(100) AND user_id = auth.uid()
  RETURNING user_id
)
SELECT is((SELECT user_id FROM removed), auth.uid(), 'a guest can leave voluntarily');
SELECT is((SELECT household_id FROM public.household_members WHERE user_id=auth.uid()),pg_temp.fixture_id(102),'leaving retains only the original membership');
SELECT throws_ok($$SELECT public.join_household(current_setting('test.before_leave'))$$,
  'P0001', 'code invalide', 'voluntary departure also retires the previous code');

RESET ROLE;
SELECT is(public.record_apple_household_entitlement(pg_temp.fixture_id(100), pg_temp.fixture_id(1),
  '123456789', 'famille', false, now(), now() + interval '1 minute', now() + interval '1 minute'),
  'gratuit', 'expired Apple entitlement returns to the free plan');
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM pg_temp.login(5); END $$;
SELECT throws_ok($$SELECT public.accept_household_invitation(current_setting('test.after_expiry')::uuid)$$,
  'P0001', 'invitation_invalide', 'a pending email invitation cannot be used after downgrade');
DO $$ BEGIN PERFORM pg_temp.login(1); END $$;
WITH revoked AS (
  UPDATE public.household_invitations SET status = 'revoked'
    WHERE token = current_setting('test.after_expiry')::uuid AND status = 'pending' RETURNING id
)
SELECT is((SELECT count(id) FROM revoked), 1::bigint, 'owner can still revoke a link after downgrade');
SELECT is((SELECT status FROM public.household_invitations WHERE token = current_setting('test.valid_link')::uuid),
  'accepted', 'departures preserve accepted history');
WITH removed AS (
  DELETE FROM public.household_members WHERE household_id = pg_temp.fixture_id(100)
    AND user_id = pg_temp.fixture_id(3) RETURNING user_id
)
SELECT is((SELECT user_id FROM removed), pg_temp.fixture_id(3), 'owner can still remove a guest after downgrade');
INSERT INTO public.items (id, household_id, name, purchase_date)
  SELECT pg_temp.fixture_id(n), pg_temp.fixture_id(100), 'Shared item ' || n, current_date
  FROM generate_series(210, 213) n;
DO $$ BEGIN
  PERFORM set_config('test.new_code', (SELECT invite_code FROM public.households WHERE id = pg_temp.fixture_id(100)), true);
  PERFORM pg_temp.login(3);
END $$;
INSERT INTO public.items (id, name, purchase_date) VALUES (pg_temp.fixture_id(203), 'Private before code', current_date);
INSERT INTO storage.objects (bucket_id, name) VALUES ('receipts', pg_temp.fixture_id(203)::text || '/private.pdf');
SELECT is(public.join_household_private(' ' || lower(current_setting('test.new_code')) || ' '), pg_temp.fixture_id(100),
  'a newly shared code still works on a free plan, ignoring case and whitespace');
SELECT ok((SELECT household_id IS NULL FROM public.items WHERE id = pg_temp.fixture_id(203)),
  'joining by code keeps previous items personal');
SELECT is(public.join_household(current_setting('test.new_code')), pg_temp.fixture_id(100),
  'the legacy client can safely repeat a join');
SELECT is((SELECT count(*) FROM storage.objects WHERE name = pg_temp.fixture_id(203)::text || '/private.pdf'),
  1::bigint, 'the guest keeps access to their personal receipt');
DO $$ BEGIN PERFORM pg_temp.login(1); END $$;
SELECT is((SELECT count(*) FROM public.items WHERE household_id = pg_temp.fixture_id(100)), 5::bigint,
  'a full free household has no extra items after a member joins');
SELECT is((SELECT count(*) FROM public.items WHERE id = pg_temp.fixture_id(203)), 0::bigint,
  'a guest’s private item is not accessible to the owner even after a legacy join');
SELECT is((SELECT count(*) FROM storage.objects WHERE name = pg_temp.fixture_id(203)::text || '/private.pdf'),
  0::bigint, 'a guest’s private receipt is not accessible to the owner');

-- The privileged account-deletion path removes memberships before empty households.
RESET ROLE;
SET LOCAL ROLE service_role;
WITH removed AS (
  DELETE FROM public.household_members WHERE user_id = pg_temp.fixture_id(1) RETURNING user_id
)
SELECT is((SELECT count(*) FROM removed), 2::bigint, 'privileged account deletion can remove the owner');
DELETE FROM public.household_invitations WHERE household_id = pg_temp.fixture_id(101);
DELETE FROM public.households WHERE id = pg_temp.fixture_id(101);
SELECT is((SELECT count(*) FROM public.households WHERE id = pg_temp.fixture_id(101)), 0::bigint,
  'a personal household can be deleted');
SELECT is((SELECT count(*) FROM public.household_invitations WHERE household_id = pg_temp.fixture_id(100)
  AND status = 'pending'), 0::bigint, 'owner deletion revokes remaining pending links');
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM pg_temp.login(3); END $$;
SELECT ok(public.can_access_item(pg_temp.fixture_id(200), auth.uid()), 'other members retain shared items after owner account deletion');
WITH removed AS (
  DELETE FROM public.household_members WHERE household_id = pg_temp.fixture_id(100)
    AND user_id = auth.uid() RETURNING user_id
)
SELECT is((SELECT count(*) FROM removed), 0::bigint, 'the last guest cannot leave a household without its owner');
SELECT ok(public.can_access_item(pg_temp.fixture_id(200), auth.uid()), 'the last guest retains access after the refused departure');
DO $$ BEGIN
  PERFORM set_config('test.orphan_code', (SELECT invite_code FROM public.households WHERE id = pg_temp.fixture_id(100)), true);
  PERFORM pg_temp.login(6);
END $$;
SELECT throws_ok($$SELECT public.join_household(current_setting('test.orphan_code'))$$,
  'P0001', 'code invalide', 'a household without its owner cannot accept new members');

-- A user creating their own household keeps the existing import behavior.
DO $$ BEGIN PERFORM pg_temp.login(7); END $$;
INSERT INTO public.items (id, name, purchase_date) VALUES (pg_temp.fixture_id(207), 'My own item', current_date);
DO $$ BEGIN
  PERFORM set_config('test.created_id', public.create_household('My household')::text, true);
END $$;
SELECT is((SELECT household_id FROM public.items WHERE id = pg_temp.fixture_id(207)),
  current_setting('test.created_id')::uuid, 'creating a personal household still attaches the creator’s existing items');
RESET ROLE;
SET LOCAL ROLE service_role;
WITH removed AS (
  DELETE FROM public.household_members WHERE household_id = pg_temp.fixture_id(100)
    AND user_id = pg_temp.fixture_id(3) RETURNING user_id
)
SELECT is((SELECT user_id FROM removed), pg_temp.fixture_id(3), 'account deletion can also remove the last guest');

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
