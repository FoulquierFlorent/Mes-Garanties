-- Candidate only. Requires access to auth.sessions in an isolated project.
BEGIN;
CREATE TABLE public.push_devices (
 session_id uuid PRIMARY KEY REFERENCES auth.sessions(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 platform text NOT NULL CHECK(platform IN ('ios','android')),
 token text NOT NULL UNIQUE CHECK(length(token) BETWEEN 32 AND 4096),
 updated_at timestamptz NOT NULL DEFAULT now(),
 last_day date,
 last_test_at timestamptz,
 lease uuid,
 lease_until timestamptz
);
ALTER TABLE public.push_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_devices FROM PUBLIC, anon, authenticated;
GRANT SELECT,DELETE,UPDATE ON public.push_devices TO service_role;
CREATE FUNCTION public.set_push_device(sid uuid, person uuid, os text, device_token text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(device_token, 35904));
 IF NOT EXISTS(SELECT FROM auth.sessions WHERE id=sid AND user_id=person
     AND (not_after IS NULL OR not_after>now()) FOR SHARE) THEN RETURN false; END IF;
 DELETE FROM public.push_devices WHERE token=device_token AND session_id<>sid;
 INSERT INTO public.push_devices(session_id,user_id,platform,token) VALUES(sid,person,os,device_token)
 ON CONFLICT(session_id) DO UPDATE SET token=excluded.token,platform=excluded.platform,updated_at=now(),
 lease=CASE WHEN push_devices.token=excluded.token THEN push_devices.lease END,
 lease_until=CASE WHEN push_devices.token=excluded.token THEN push_devices.lease_until END;
 RETURN true;
END $$;
CREATE FUNCTION public.claim_push_device(sid uuid,person uuid,day_key date)
RETURNS TABLE(token text,platform text,lease uuid) LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 UPDATE public.push_devices d SET lease=gen_random_uuid(),lease_until=now()+interval '10 minutes'
 FROM auth.sessions s WHERE d.session_id=sid AND d.user_id=person AND s.id=sid AND s.user_id=person
 AND (s.not_after IS NULL OR s.not_after>now()) AND d.updated_at>now()-interval '90 days'
 AND day_key=(now() AT TIME ZONE 'Europe/Paris')::date
 AND (d.last_day IS NULL OR d.last_day<day_key) AND (d.lease_until IS NULL OR d.lease_until<now())
 RETURNING d.token,d.platform,d.lease
$$;
-- Separate account-level record prevents a disable/re-enable, a session change,
-- or a new token from bypassing the test limit. It contains no push token.
CREATE TABLE public.push_test_attempts (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 last_test_at timestamptz NOT NULL
);
ALTER TABLE public.push_test_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_test_attempts FROM PUBLIC, anon, authenticated;
-- Manual test sends are restricted to the current session on a server-allowlisted
-- account. The atomic claim rate-limits the account to one test per two minutes.
CREATE FUNCTION public.claim_push_test(sid uuid,person uuid,os text)
RETURNS TABLE(token text,platform text,last_test_at timestamptz) LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE claimed_at timestamptz;
BEGIN
 IF NOT EXISTS(SELECT FROM auth.sessions s WHERE s.id=sid AND s.user_id=person
    AND (s.not_after IS NULL OR s.not_after>now()) FOR SHARE) THEN RETURN; END IF;
 IF NOT EXISTS(SELECT FROM public.push_devices d WHERE d.session_id=sid AND d.user_id=person
    AND d.platform=os AND d.updated_at>now()-interval '90 days' FOR UPDATE) THEN RETURN; END IF;
 INSERT INTO public.push_test_attempts(user_id,last_test_at) VALUES(person,clock_timestamp())
 ON CONFLICT(user_id) DO UPDATE SET last_test_at=excluded.last_test_at
 WHERE push_test_attempts.last_test_at<now()-interval '2 minutes'
 RETURNING push_test_attempts.last_test_at INTO claimed_at;
 IF NOT FOUND THEN RETURN; END IF;
 RETURN QUERY UPDATE public.push_devices d SET last_test_at=claimed_at
 WHERE d.session_id=sid AND d.user_id=person AND d.platform=os
 RETURNING d.token,d.platform,d.last_test_at;
END $$;
REVOKE ALL ON FUNCTION public.set_push_device(uuid,uuid,text,text),public.claim_push_device(uuid,uuid,date),public.claim_push_test(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.set_push_device(uuid,uuid,text,text),public.claim_push_device(uuid,uuid,date),public.claim_push_test(uuid,uuid,text) TO service_role;
COMMIT;
