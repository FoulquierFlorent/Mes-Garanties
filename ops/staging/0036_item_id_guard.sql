-- Preproduction only. Install before enabling the post-delete storage cleanup.
-- No data backfill. Keep just the UUID that names a storage folder, never its owner.
BEGIN;
SET LOCAL lock_timeout = '4s';

CREATE SCHEMA mg_item_guard;
REVOKE ALL ON SCHEMA mg_item_guard FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE mg_item_guard.reserved_ids (id uuid PRIMARY KEY);
REVOKE ALL ON TABLE mg_item_guard.reserved_ids FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE mg_item_guard.reserved_ids ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION mg_item_guard.reserve_id()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- A unique insert (not a snapshot lookup) also arbitrates concurrent reuse.
    INSERT INTO mg_item_guard.reserved_ids(id) VALUES (NEW.id);
  ELSIF TG_OP = 'DELETE' THEN
    -- Include pre-migration rows when they are first deleted. A rollback undoes both changes.
    INSERT INTO mg_item_guard.reserved_ids(id) VALUES (OLD.id) ON CONFLICT DO NOTHING;
  ELSIF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'item_id_immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION mg_item_guard.reserve_id() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER reserve_item_storage_id
AFTER INSERT OR DELETE OR UPDATE OF id ON public.items
FOR EACH ROW EXECUTE FUNCTION mg_item_guard.reserve_id();
COMMIT;
