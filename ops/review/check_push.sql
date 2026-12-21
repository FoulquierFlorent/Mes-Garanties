-- Isolated PostgreSQL fixtures only.
BEGIN;
DO $$
DECLARE u uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
 day_key date:=(now() AT TIME ZONE 'Europe/Paris')::date; t text:=repeat('a',64);
BEGIN
 IF has_table_privilege('authenticated','public.push_devices','SELECT') OR has_table_privilege('anon','public.push_devices','INSERT')
 OR has_table_privilege('authenticated','public.push_test_attempts','SELECT')
 OR has_function_privilege('authenticated','public.set_push_device(uuid,uuid,text,text)','EXECUTE')
 OR has_function_privilege('authenticated','public.claim_push_test(uuid,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'access'; END IF;
 INSERT INTO auth.users(id,email) VALUES(u,'a@example.invalid'),(v,'b@example.invalid');
 INSERT INTO auth.sessions(id,user_id) VALUES(sid,u);
 IF set_push_device(sid,v,'ios',t) THEN RAISE EXCEPTION 'wrong account'; END IF;
 IF NOT set_push_device(sid,u,'ios',t) THEN RAISE EXCEPTION 'registration'; END IF;
 IF EXISTS(SELECT FROM claim_push_test(sid,v,'ios')) OR EXISTS(SELECT FROM claim_push_test(sid,u,'android')) THEN RAISE EXCEPTION 'test unauthorized'; END IF;
 IF NOT EXISTS(SELECT FROM claim_push_test(sid,u,'ios')) THEN RAISE EXCEPTION 'test claim'; END IF;
 IF EXISTS(SELECT FROM claim_push_test(sid,u,'ios')) THEN RAISE EXCEPTION 'test rate limit'; END IF;
 IF EXISTS(SELECT FROM claim_push_device(sid,u,day_key+1)) THEN RAISE EXCEPTION 'wrong day'; END IF;
 IF NOT EXISTS(SELECT FROM claim_push_device(sid,u,day_key)) THEN RAISE EXCEPTION 'claim'; END IF;
 IF EXISTS(SELECT FROM claim_push_device(sid,u,day_key)) THEN RAISE EXCEPTION 'overlap'; END IF;
 UPDATE push_devices SET last_day=day_key,lease=NULL,lease_until=NULL WHERE session_id=sid;
 PERFORM set_push_device(sid,u,'ios',repeat('c',64));
 IF EXISTS(SELECT FROM claim_push_device(sid,u,day_key)) THEN RAISE EXCEPTION 'duplicate'; END IF;
 IF EXISTS(SELECT FROM claim_push_test(sid,u,'ios')) THEN RAISE EXCEPTION 'rotation bypasses test rate limit'; END IF;
 DELETE FROM push_devices WHERE session_id=sid;
 PERFORM set_push_device(sid,u,'ios',repeat('c',64));
 IF EXISTS(SELECT FROM claim_push_test(sid,u,'ios')) THEN RAISE EXCEPTION 'disable bypasses test rate limit'; END IF;
 UPDATE push_test_attempts SET last_test_at=now()-interval '3 minutes' WHERE user_id=u;
 IF NOT EXISTS(SELECT FROM claim_push_test(sid,u,'ios')) THEN RAISE EXCEPTION 'test retry'; END IF;

 DELETE FROM auth.sessions WHERE id=sid;
 IF EXISTS(SELECT FROM push_devices WHERE session_id=sid) THEN RAISE EXCEPTION 'logout'; END IF;
END $$;
ROLLBACK;
