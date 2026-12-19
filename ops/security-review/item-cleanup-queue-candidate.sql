-- Review candidate only. Requires integration with a trusted cleanup worker.
BEGIN;
CREATE TABLE public.item_file_cleanup_queue (
 item_id uuid PRIMARY KEY,
 created_at timestamptz NOT NULL DEFAULT now(),
 attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
 next_attempt_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.item_file_cleanup_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.item_file_cleanup_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE, DELETE ON public.item_file_cleanup_queue TO service_role;
CREATE OR REPLACE FUNCTION public.enqueue_deleted_item_files()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
 INSERT INTO public.item_file_cleanup_queue(item_id) VALUES (OLD.id)
 ON CONFLICT (item_id) DO NOTHING;
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.enqueue_deleted_item_files() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER enqueue_deleted_item_files AFTER DELETE ON public.items
FOR EACH ROW EXECUTE FUNCTION public.enqueue_deleted_item_files();
-- Prevent reuse of a UUID while its old files await cleanup.
CREATE OR REPLACE FUNCTION public.guard_pending_cleanup_item_id()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM public.item_file_cleanup_queue WHERE item_id = NEW.id) THEN
   RAISE EXCEPTION 'item_cleanup_pending';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_pending_cleanup_item_id() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_pending_cleanup_item_id BEFORE INSERT OR UPDATE OF id ON public.items
FOR EACH ROW EXECUTE FUNCTION public.guard_pending_cleanup_item_id();
ALTER TABLE public.item_file_cleanup_queue ADD COLUMN lease_token uuid, ADD COLUMN lease_until timestamptz;
CREATE FUNCTION public.claim_item_cleanup()
RETURNS TABLE(item_id uuid, attempts integer, lease_token uuid)
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $
 WITH candidate AS (
 SELECT q.item_id FROM public.item_file_cleanup_queue q
 WHERE q.next_attempt_at <= clock_timestamp()
 AND (q.lease_until IS NULL OR q.lease_until <= clock_timestamp())
 ORDER BY q.next_attempt_at, q.item_id LIMIT 1 FOR UPDATE SKIP LOCKED
 )
 UPDATE public.item_file_cleanup_queue q
 SET lease_token = gen_random_uuid(), lease_until = clock_timestamp() + interval '15 minutes'
 FROM candidate c WHERE q.item_id = c.item_id
 RETURNING q.item_id, q.attempts, q.lease_token
$;
REVOKE ALL ON FUNCTION public.claim_item_cleanup() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_item_cleanup() TO service_role;
-- Keep completed IDs permanently reserved; stale workers must never target a reused ID.
ALTER TABLE public.item_file_cleanup_queue ADD COLUMN completed_at timestamptz;
CREATE OR REPLACE FUNCTION public.claim_item_cleanup()
RETURNS TABLE(item_id uuid, attempts integer, lease_token uuid)
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $
 WITH candidate AS (
 SELECT q.item_id FROM public.item_file_cleanup_queue q
 WHERE q.completed_at IS NULL AND q.next_attempt_at <= clock_timestamp()
 AND (q.lease_until IS NULL OR q.lease_until <= clock_timestamp())
 ORDER BY q.next_attempt_at, q.item_id LIMIT 1 FOR UPDATE SKIP LOCKED
 )
 UPDATE public.item_file_cleanup_queue q
 SET lease_token = gen_random_uuid(), lease_until = clock_timestamp() + interval '15 minutes'
 FROM candidate c WHERE q.item_id = c.item_id
 RETURNING q.item_id, q.attempts, q.lease_token
$;
COMMIT;
-- Worker requirements: verify absence of item, clean exact UUID folders in both
-- buckets, paginate, retain task on any failure, use bounded backoff, acknowledge
-- only after both folders are empty. Test concurrency and account deletion before deployment.
