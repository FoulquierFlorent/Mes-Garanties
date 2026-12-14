-- LAB ONLY: never apply to a real application database.
-- The local runner sets the marker on its freshly initialized disposable stack.
DO $$ BEGIN
  IF current_setting('mg_doc_lab.disposable', true) IS DISTINCT FROM 'yes'
     OR to_regnamespace('mg_doc_lab') IS NOT NULL THEN
    RAISE EXCEPTION 'Storage laboratory requires a fresh local stack';
  END IF;
END $$;
CREATE SCHEMA mg_doc_lab;
REVOKE ALL ON SCHEMA mg_doc_lab FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA mg_doc_lab TO authenticated, service_role;
CREATE FUNCTION mg_doc_lab.actor() RETURNS uuid
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog
AS $$ SELECT auth.uid() $$;

CREATE TABLE mg_doc_lab.households (
  id uuid PRIMARY KEY
);
CREATE TABLE mg_doc_lab.members (
  household_id uuid NOT NULL REFERENCES mg_doc_lab.households(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'member', 'reader')),
  PRIMARY KEY (household_id, user_id)
);
ALTER TABLE mg_doc_lab.households ENABLE ROW LEVEL SECURITY;
ALTER TABLE mg_doc_lab.members ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_membership ON mg_doc_lab.members FOR SELECT TO authenticated
  USING (user_id = (SELECT mg_doc_lab.actor()));
GRANT SELECT ON mg_doc_lab.members TO authenticated;

CREATE FUNCTION mg_doc_lab.can_read_scope(p_owner uuid, p_household uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog
AS $$
  SELECT mg_doc_lab.actor() IS NOT NULL AND
    CASE WHEN p_household IS NULL THEN p_owner = mg_doc_lab.actor()
    ELSE EXISTS (SELECT 1 FROM mg_doc_lab.members m
      WHERE m.household_id = p_household AND m.user_id = mg_doc_lab.actor())
    END
$$;

CREATE FUNCTION mg_doc_lab.can_manage_scope(p_owner uuid, p_household uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog
AS $$
  SELECT mg_doc_lab.actor() IS NOT NULL AND
    CASE WHEN p_household IS NULL THEN p_owner = mg_doc_lab.actor()
    ELSE EXISTS (SELECT 1 FROM mg_doc_lab.members m
      WHERE m.household_id = p_household AND m.user_id = mg_doc_lab.actor()
        AND (m.role IN ('owner', 'admin') OR (m.role = 'member' AND p_owner = mg_doc_lab.actor())))
    END
$$;

CREATE TABLE mg_doc_lab.items (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  household_id uuid REFERENCES mg_doc_lab.households(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  scope_key text GENERATED ALWAYS AS
    (CASE WHEN household_id IS NULL THEN 'p:' || owner_id::text ELSE 'h:' || household_id::text END) STORED,
  trashed_at timestamptz,
  UNIQUE (id, scope_key)
);
CREATE TABLE mg_doc_lab.documents (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  household_id uuid REFERENCES mg_doc_lab.households(id) ON DELETE RESTRICT,
  original_name text NOT NULL CHECK (length(trim(original_name)) BETWEEN 1 AND 255),
  byte_size bigint NOT NULL CHECK (byte_size > 0),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  -- An opaque storage locator; no filename or user input determines the path.
  storage_key text GENERATED ALWAYS AS ('documents/' || id::text) STORED UNIQUE,
  scope_key text GENERATED ALWAYS AS
    (CASE WHEN household_id IS NULL THEN 'p:' || owner_id::text ELSE 'h:' || household_id::text END) STORED,
  trashed_at timestamptz,
  UNIQUE (id, scope_key)
);
CREATE INDEX documents_scope_hash ON mg_doc_lab.documents(scope_key, sha256, byte_size);
CREATE TABLE mg_doc_lab.links (
  document_id uuid NOT NULL,
  item_id uuid NOT NULL,
  scope_key text NOT NULL,
  PRIMARY KEY (document_id, item_id),
  -- These two foreign keys enforce compatible scopes even for a privileged importer.
  FOREIGN KEY (document_id, scope_key) REFERENCES mg_doc_lab.documents(id, scope_key) ON DELETE RESTRICT,
  FOREIGN KEY (item_id, scope_key) REFERENCES mg_doc_lab.items(id, scope_key) ON DELETE CASCADE
);
CREATE INDEX links_item ON mg_doc_lab.links(item_id);

ALTER TABLE mg_doc_lab.items ENABLE ROW LEVEL SECURITY;
ALTER TABLE mg_doc_lab.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE mg_doc_lab.links ENABLE ROW LEVEL SECURITY;

CREATE POLICY item_read ON mg_doc_lab.items FOR SELECT TO authenticated
  USING (mg_doc_lab.can_read_scope(owner_id, household_id)
    AND (trashed_at IS NULL OR mg_doc_lab.can_manage_scope(owner_id, household_id)));
CREATE POLICY doc_read ON mg_doc_lab.documents FOR SELECT TO authenticated
  USING (mg_doc_lab.can_read_scope(owner_id, household_id)
    AND (trashed_at IS NULL OR mg_doc_lab.can_manage_scope(owner_id, household_id)));
CREATE POLICY item_trash ON mg_doc_lab.items FOR UPDATE TO authenticated
  USING (mg_doc_lab.can_manage_scope(owner_id, household_id))
  WITH CHECK (mg_doc_lab.can_manage_scope(owner_id, household_id));
CREATE POLICY doc_trash ON mg_doc_lab.documents FOR UPDATE TO authenticated
  USING (mg_doc_lab.can_manage_scope(owner_id, household_id))
  WITH CHECK (mg_doc_lab.can_manage_scope(owner_id, household_id));

-- Users may only change the trash state. They cannot forge owner, scope, hash,
-- size or file path; creation/import is reserved for a future verified uploader.
GRANT SELECT ON mg_doc_lab.items, mg_doc_lab.documents TO authenticated;
GRANT UPDATE (trashed_at) ON mg_doc_lab.items, mg_doc_lab.documents TO authenticated;

CREATE FUNCTION mg_doc_lab.normalize_trash_time() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog
AS $$ BEGIN
  IF NEW.trashed_at IS NOT NULL THEN
    NEW.trashed_at := coalesce(OLD.trashed_at, statement_timestamp());
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER item_trash_time BEFORE UPDATE OF trashed_at ON mg_doc_lab.items
  FOR EACH ROW EXECUTE FUNCTION mg_doc_lab.normalize_trash_time();
CREATE TRIGGER doc_trash_time BEFORE UPDATE OF trashed_at ON mg_doc_lab.documents
  FOR EACH ROW EXECUTE FUNCTION mg_doc_lab.normalize_trash_time();

CREATE FUNCTION mg_doc_lab.can_read_link(p_document uuid, p_item uuid, p_scope text) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM mg_doc_lab.documents d CROSS JOIN mg_doc_lab.items i
    WHERE d.id = p_document AND i.id = p_item
      AND d.scope_key = p_scope AND i.scope_key = p_scope
      AND d.trashed_at IS NULL AND i.trashed_at IS NULL
  )
$$;
CREATE FUNCTION mg_doc_lab.can_manage_link(p_document uuid, p_item uuid, p_scope text) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM mg_doc_lab.documents d CROSS JOIN mg_doc_lab.items i
    WHERE d.id = p_document AND i.id = p_item
      AND d.scope_key = p_scope AND i.scope_key = p_scope
      AND d.trashed_at IS NULL AND i.trashed_at IS NULL
      AND mg_doc_lab.can_manage_scope(d.owner_id, d.household_id)
      AND mg_doc_lab.can_manage_scope(i.owner_id, i.household_id)
  )
$$;
CREATE POLICY link_read ON mg_doc_lab.links FOR SELECT TO authenticated
  USING (mg_doc_lab.can_read_link(document_id, item_id, scope_key));
CREATE POLICY link_create ON mg_doc_lab.links FOR INSERT TO authenticated
  WITH CHECK (mg_doc_lab.can_manage_link(document_id, item_id, scope_key));
CREATE POLICY link_remove ON mg_doc_lab.links FOR DELETE TO authenticated
  USING (mg_doc_lab.can_manage_link(document_id, item_id, scope_key));
GRANT SELECT, INSERT, DELETE ON mg_doc_lab.links TO authenticated;

-- Views must not bypass RLS. Trash is visible only to authorized managers;
-- active documents may have no links at all.
CREATE VIEW mg_doc_lab.library WITH (security_invoker = true) AS
  SELECT * FROM mg_doc_lab.documents WHERE trashed_at IS NULL;
CREATE VIEW mg_doc_lab.document_trash WITH (security_invoker = true) AS
  SELECT * FROM mg_doc_lab.documents WHERE trashed_at IS NOT NULL;
CREATE VIEW mg_doc_lab.active_items WITH (security_invoker = true) AS
  SELECT * FROM mg_doc_lab.items WHERE trashed_at IS NULL;
CREATE VIEW mg_doc_lab.item_trash WITH (security_invoker = true) AS
  SELECT * FROM mg_doc_lab.items WHERE trashed_at IS NOT NULL;
GRANT SELECT ON mg_doc_lab.library, mg_doc_lab.document_trash, mg_doc_lab.active_items, mg_doc_lab.item_trash TO authenticated;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA mg_doc_lab FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA mg_doc_lab TO authenticated;

-- Only the trusted test importer may register verified objects.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA mg_doc_lab TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA mg_doc_lab TO service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA mg_doc_lab FROM anon;
-- The bucket itself is created using the local Storage API.
-- No INSERT, UPDATE or DELETE policy for client file operations.
-- A pending/unregistered object and a trashed document cannot be downloaded.
CREATE POLICY mg_doc_lab_original_read ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'mg-documents-lab'
  AND EXISTS (
    SELECT 1 FROM mg_doc_lab.documents d
    WHERE d.storage_key = storage.objects.name AND d.trashed_at IS NULL
  )
);
-- Private server-only import reservations. A primary-key claim MUST be won
-- before writing bytes; a storage conflict response is not a concurrency lock.
CREATE TABLE mg_doc_lab.upload_intents (
  id uuid PRIMARY KEY,
  token uuid NOT NULL UNIQUE,
  owner_id uuid NOT NULL,
  household_id uuid REFERENCES mg_doc_lab.households(id) ON DELETE RESTRICT,
  original_name text NOT NULL CHECK (length(trim(original_name)) BETWEEN 1 AND 255),
  byte_size bigint NOT NULL CHECK (byte_size BETWEEN 1 AND 8388608),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  published_at timestamptz
);
ALTER TABLE mg_doc_lab.upload_intents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mg_doc_lab.upload_intents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON mg_doc_lab.upload_intents TO service_role;

CREATE FUNCTION mg_doc_lab.claim_upload(p_id uuid, p_token uuid, p_owner uuid,
  p_household uuid, p_name text, p_size bigint, p_hash text) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog
AS $$
BEGIN
  IF p_household IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM mg_doc_lab.members m WHERE m.household_id=p_household
      AND m.user_id=p_owner AND m.role IN ('owner','admin','member')
  ) THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('document:'||p_id::text,0));
  IF EXISTS (SELECT 1 FROM mg_doc_lab.documents d WHERE d.id=p_id)
    OR EXISTS (SELECT 1 FROM mg_doc_lab.legacy_copy_manifest m WHERE m.document_id=p_id)
    THEN RETURN false; END IF;
  INSERT INTO mg_doc_lab.upload_intents(id,token,owner_id,household_id,original_name,byte_size,sha256)
    VALUES(p_id,p_token,p_owner,p_household,p_name,p_size,p_hash)
    ON CONFLICT (id) DO NOTHING;
  RETURN FOUND;
END $$;

-- Only the trusted server may call this, after reading and verifying stored
-- bytes against the reservation. Row lock and a transaction make publication
-- idempotent. No overwrite, no purge, no takeover of an uncertain reservation.
CREATE FUNCTION mg_doc_lab.publish_upload(p_id uuid, p_token uuid,
  p_size bigint, p_hash text) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog
AS $$
DECLARE intent mg_doc_lab.upload_intents%ROWTYPE;
BEGIN
  SELECT * INTO intent FROM mg_doc_lab.upload_intents u WHERE u.id=p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF intent.protocol IS DISTINCT FROM 'classic' OR intent.token IS DISTINCT FROM p_token
    OR intent.byte_size IS DISTINCT FROM p_size OR intent.sha256 IS DISTINCT FROM p_hash THEN RETURN false; END IF;
  IF intent.household_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM mg_doc_lab.members m WHERE m.household_id=intent.household_id
      AND m.user_id=intent.owner_id AND m.role IN ('owner','admin','member')
  ) THEN RETURN false; END IF;
  IF intent.published_at IS NOT NULL THEN
    RETURN EXISTS (SELECT 1 FROM mg_doc_lab.documents d
      WHERE d.id=p_id AND d.owner_id=intent.owner_id
        AND d.household_id IS NOT DISTINCT FROM intent.household_id
        AND d.byte_size=intent.byte_size AND d.sha256=intent.sha256);
  END IF;
  INSERT INTO mg_doc_lab.documents(id,owner_id,household_id,original_name,byte_size,sha256)
    VALUES(intent.id,intent.owner_id,intent.household_id,intent.original_name,intent.byte_size,intent.sha256);
  UPDATE mg_doc_lab.upload_intents SET published_at=statement_timestamp() WHERE id=p_id;
  RETURN true;
END $$;
REVOKE EXECUTE ON FUNCTION mg_doc_lab.claim_upload(uuid,uuid,uuid,uuid,text,bigint,text),
  mg_doc_lab.publish_upload(uuid,uuid,bigint,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION mg_doc_lab.claim_upload(uuid,uuid,uuid,uuid,text,bigint,text),
  mg_doc_lab.publish_upload(uuid,uuid,bigint,text) TO service_role;

-- Separate synthetic warranty record and append-only change journal.
-- No public.items changes. These are local-only laboratory objects.
CREATE TABLE mg_doc_lab.warranty_records (
  id uuid PRIMARY KEY REFERENCES mg_doc_lab.items(id) ON DELETE RESTRICT,
  revision bigint NOT NULL DEFAULT 0 CHECK (revision BETWEEN 0 AND 9007199254740991),
  purchase_date date NOT NULL,
  warranty_months integer NOT NULL,
  warranty_details jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(warranty_details)='object'),
  store_warranty_years integer,
  brand_warranty_years integer,
  constructor_warranty_years integer,
  extension_warranty_years integer,
  repair_warranty_years integer
);
CREATE TABLE mg_doc_lab.warranty_history (
  item_id uuid NOT NULL REFERENCES mg_doc_lab.warranty_records(id) ON DELETE RESTRICT,
  revision bigint NOT NULL,
  actor_id uuid NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  changes jsonb NOT NULL CHECK (jsonb_typeof(changes)='array'),
  PRIMARY KEY (item_id,revision)
);
ALTER TABLE mg_doc_lab.warranty_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE mg_doc_lab.warranty_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY warranty_record_read ON mg_doc_lab.warranty_records FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM mg_doc_lab.items i WHERE i.id=warranty_records.id AND i.trashed_at IS NULL));
CREATE POLICY warranty_history_read ON mg_doc_lab.warranty_history FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM mg_doc_lab.items i WHERE i.id=warranty_history.item_id AND i.trashed_at IS NULL));
REVOKE ALL ON mg_doc_lab.warranty_records, mg_doc_lab.warranty_history FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON mg_doc_lab.warranty_records, mg_doc_lab.warranty_history TO authenticated;
GRANT SELECT, INSERT, UPDATE ON mg_doc_lab.warranty_records TO service_role;
GRANT SELECT, INSERT ON mg_doc_lab.warranty_history TO service_role;

CREATE FUNCTION mg_doc_lab.valid_civil_date(p_text text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
  RETURN p_text IS NOT NULL AND p_text ~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
    AND to_char(p_text::date,'YYYY-MM-DD')=p_text;
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN RETURN false;
END $fn$;

CREATE FUNCTION mg_doc_lab.valid_commercial_term(p_term jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE mode text; start_date date; months integer;
BEGIN
  IF jsonb_typeof(p_term) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  IF jsonb_typeof(p_term->'mode') IS DISTINCT FROM 'string' THEN RETURN false; END IF;
  mode := p_term->>'mode';
  IF mode='unknown' THEN
    RETURN p_term-ARRAY['mode','startDate']::text[]='{}'::jsonb AND
      (NOT (p_term?'startDate') OR (jsonb_typeof(p_term->'startDate')='string' AND mg_doc_lab.valid_civil_date(p_term->>'startDate')));
  END IF;
  IF jsonb_typeof(p_term->'startDate') IS DISTINCT FROM 'string' OR NOT mg_doc_lab.valid_civil_date(p_term->>'startDate') THEN RETURN false; END IF;
  start_date := (p_term->>'startDate')::date;
  IF mode='lifetime' THEN RETURN p_term-ARRAY['mode','startDate']::text[]='{}'::jsonb; END IF;
  IF mode='date' THEN
    RETURN p_term-ARRAY['mode','startDate','endDate']::text[]='{}'::jsonb AND
      jsonb_typeof(p_term->'endDate')='string' AND mg_doc_lab.valid_civil_date(p_term->>'endDate')
      AND (p_term->>'endDate')::date>=start_date;
  END IF;
  IF mode='months' THEN
    IF p_term-ARRAY['mode','startDate','months']::text[]<>'{}'::jsonb OR
       jsonb_typeof(p_term->'months') IS DISTINCT FROM 'number' OR
       (p_term->>'months') !~ '^[1-9][0-9]{0,3}$' THEN RETURN false; END IF;
    months := (p_term->>'months')::integer;
    RETURN months BETWEEN 1 AND 1200 AND start_date+make_interval(months=>months)<=date '9999-12-31';
  END IF;
  RETURN false;
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range THEN RETURN false;
END $fn$;

-- Server-only function: p_actor is obtained by a trusted server from getUser,
-- never from the browser request. No privileged key or RPC grant for clients.
CREATE FUNCTION mg_doc_lab.save_commercial_terms(p_actor uuid,p_item uuid,p_revision bigint,p_changes jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE
  item_row mg_doc_lab.items%ROWTYPE;
  old_row mg_doc_lab.warranty_records%ROWTYPE;
  new_row mg_doc_lab.warranty_records%ROWTYPE;
  role_name text;
  terms jsonb;
  entry record;
  journal jsonb := '[]'::jsonb;
  previous jsonb;
BEGIN
  IF p_actor IS NULL OR p_revision IS NULL OR p_revision<0 OR
     p_revision>=9007199254740991 OR jsonb_typeof(p_changes) IS DISTINCT FROM 'object' OR p_changes='{}'::jsonb
  THEN RETURN NULL; END IF;
  -- Locks serialize scope changes and membership removals with this mutation.
  SELECT * INTO item_row FROM mg_doc_lab.items i WHERE i.id=p_item FOR SHARE;
  IF NOT FOUND OR item_row.trashed_at IS NOT NULL THEN RETURN NULL; END IF;
  IF item_row.household_id IS NULL THEN
    IF item_row.owner_id IS DISTINCT FROM p_actor THEN RETURN NULL; END IF;
  ELSE
    SELECT m.role INTO role_name FROM mg_doc_lab.members m
      WHERE m.household_id=item_row.household_id AND m.user_id=p_actor FOR SHARE;
    IF NOT FOUND OR NOT (role_name IN ('owner','admin') OR (role_name='member' AND item_row.owner_id=p_actor)) THEN RETURN NULL; END IF;
  END IF;
  SELECT * INTO old_row FROM mg_doc_lab.warranty_records w WHERE w.id=p_item FOR UPDATE;
  IF NOT FOUND OR old_row.revision<>p_revision THEN RETURN NULL; END IF;
  terms := coalesce(old_row.warranty_details->'commercial_terms_v1','{}'::jsonb);
  IF jsonb_typeof(terms) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
  FOR entry IN SELECT key,value FROM jsonb_each(p_changes) ORDER BY key LOOP
    IF entry.key NOT IN ('store','brand','constructor','extension','repair') OR
       mg_doc_lab.valid_commercial_term(entry.value) IS DISTINCT FROM true THEN RETURN NULL; END IF;
    previous := CASE WHEN terms?entry.key THEN terms->entry.key
      ELSE jsonb_build_object('legacyYears',to_jsonb(old_row)->(entry.key||'_warranty_years'),
        'startDate',coalesce(nullif(old_row.warranty_details->entry.key->>'start_date',''),old_row.purchase_date::text)) END;
    journal := journal||jsonb_build_array(jsonb_build_object('key',entry.key,'before',previous,'after',entry.value));
  END LOOP;
  UPDATE mg_doc_lab.warranty_records SET
    revision=old_row.revision+1,
    warranty_details=jsonb_set(old_row.warranty_details,ARRAY['commercial_terms_v1'],terms||p_changes,true),
    store_warranty_years=CASE WHEN p_changes?'store' THEN NULL ELSE old_row.store_warranty_years END,
    brand_warranty_years=CASE WHEN p_changes?'brand' THEN NULL ELSE old_row.brand_warranty_years END,
    constructor_warranty_years=CASE WHEN p_changes?'constructor' THEN NULL ELSE old_row.constructor_warranty_years END,
    extension_warranty_years=CASE WHEN p_changes?'extension' THEN NULL ELSE old_row.extension_warranty_years END,
    repair_warranty_years=CASE WHEN p_changes?'repair' THEN NULL ELSE old_row.repair_warranty_years END
  WHERE id=p_item AND revision=p_revision RETURNING * INTO new_row;
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO mg_doc_lab.warranty_history(item_id,revision,actor_id,changes)
    VALUES(p_item,new_row.revision,p_actor,journal);
  RETURN to_jsonb(new_row);
END $fn$;
REVOKE EXECUTE ON FUNCTION mg_doc_lab.valid_civil_date(text),mg_doc_lab.valid_commercial_term(jsonb),
  mg_doc_lab.save_commercial_terms(uuid,uuid,bigint,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION mg_doc_lab.valid_civil_date(text),mg_doc_lab.valid_commercial_term(jsonb),
  mg_doc_lab.save_commercial_terms(uuid,uuid,bigint,jsonb) TO service_role;


-- LAB ONLY. Extend the same revision and journal to selected item fields.
ALTER TABLE mg_doc_lab.warranty_records ADD COLUMN price numeric(12,2) CHECK(price>=0),
  ADD COLUMN order_date date, ADD COLUMN order_number text,
  ADD COLUMN repairs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(repairs)='array');

-- Lock the item and current membership before any privileged mutation. The
-- caller is the trusted fixture which derives p_actor from the verified JWT.
CREATE FUNCTION mg_doc_lab.lock_managed_active_item(p_actor uuid,p_item uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $itemfn$
DECLARE i mg_doc_lab.items%ROWTYPE; role_name text;
BEGIN
  IF p_actor IS NULL THEN RETURN false; END IF;
  SELECT * INTO i FROM mg_doc_lab.items WHERE id=p_item FOR SHARE;
  IF NOT FOUND OR i.trashed_at IS NOT NULL THEN RETURN false; END IF;
  IF i.household_id IS NULL THEN RETURN i.owner_id=p_actor; END IF;
  SELECT m.role INTO role_name FROM mg_doc_lab.members m
    WHERE m.household_id=i.household_id AND m.user_id=p_actor FOR SHARE;
  IF NOT FOUND THEN RETURN false; END IF;
  RETURN role_name IN ('owner','admin') OR (role_name='member' AND i.owner_id=p_actor);
END $itemfn$;

CREATE FUNCTION mg_doc_lab.save_item_fields(p_actor uuid,p_item uuid,p_revision bigint,p_changes jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $itemfn$
DECLARE
  old_row mg_doc_lab.warranty_records%ROWTYPE;
  new_row mg_doc_lab.warranty_records%ROWTYPE;
  entry record; repair jsonb; repair_id text; repair_count integer; previous_repair jsonb;
  next_price numeric(12,2); next_purchase date; next_order date; next_number text; next_repairs jsonb;
  journal jsonb := '[]'::jsonb;
BEGIN
  IF p_revision IS NULL OR p_revision<0 OR p_revision>=9007199254740991
    OR jsonb_typeof(p_changes) IS DISTINCT FROM 'object' OR p_changes='{}'::jsonb
    OR NOT mg_doc_lab.lock_managed_active_item(p_actor,p_item) THEN RETURN NULL; END IF;
  SELECT * INTO old_row FROM mg_doc_lab.warranty_records WHERE id=p_item FOR UPDATE;
  IF NOT FOUND OR old_row.revision<>p_revision THEN RETURN NULL; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(p_changes) AS k(key) WHERE key IN ('add_repair','edit_repair','remove_repair'))>1 THEN RETURN NULL; END IF;
  next_price:=old_row.price; next_purchase:=old_row.purchase_date;
  next_order:=old_row.order_date; next_number:=old_row.order_number; next_repairs:=old_row.repairs;
  FOR entry IN SELECT key,value FROM jsonb_each(p_changes) ORDER BY key LOOP
    IF entry.key='price' THEN
      IF entry.value='null'::jsonb THEN next_price:=NULL;
      ELSIF jsonb_typeof(entry.value)='number' AND (entry.value#>>'{}') ~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
      THEN next_price:=(entry.value#>>'{}')::numeric;
      ELSE RETURN NULL; END IF;
      IF next_price IS DISTINCT FROM old_row.price THEN
        journal:=journal||jsonb_build_array(jsonb_build_object('key','price','before',old_row.price,'after',next_price));
      END IF;
    ELSIF entry.key='purchase_date' THEN
      IF jsonb_typeof(entry.value) IS DISTINCT FROM 'string' OR
        NOT mg_doc_lab.valid_civil_date(entry.value#>>'{}') THEN RETURN NULL; END IF;
      next_purchase:=(entry.value#>>'{}')::date;
      IF next_purchase IS DISTINCT FROM old_row.purchase_date THEN
        journal:=journal||jsonb_build_array(jsonb_build_object('key','purchase_date','before',old_row.purchase_date,'after',next_purchase));
      END IF;
    ELSIF entry.key='order_date' THEN
      IF entry.value='null'::jsonb THEN next_order:=NULL;
      ELSIF jsonb_typeof(entry.value)='string' AND mg_doc_lab.valid_civil_date(entry.value#>>'{}')
      THEN next_order:=(entry.value#>>'{}')::date;
      ELSE RETURN NULL; END IF;
      IF next_order IS DISTINCT FROM old_row.order_date THEN
        journal:=journal||jsonb_build_array(jsonb_build_object('key','order_date','before',old_row.order_date,'after',next_order));
      END IF;
    ELSIF entry.key='order_number' THEN
      IF entry.value='null'::jsonb THEN next_number:=NULL;
      ELSIF jsonb_typeof(entry.value)='string' AND length(btrim(entry.value#>>'{}')) BETWEEN 1 AND 200
      THEN next_number:=btrim(entry.value#>>'{}');
      ELSE RETURN NULL; END IF;
      IF next_number IS DISTINCT FROM old_row.order_number THEN
        -- Never duplicate private reference values in the permanent journal.
        journal:=journal||jsonb_build_array(jsonb_build_object('key','order_number','changed',true));
      END IF;
    ELSIF entry.key IN ('add_repair','edit_repair') THEN
      repair:=entry.value;
      IF jsonb_typeof(repair) IS DISTINCT FROM 'object' OR
        repair-ARRAY['id','type','returnDate','amount']::text[]<>'{}'::jsonb OR
        jsonb_typeof(repair->'id') IS DISTINCT FROM 'string' OR
        jsonb_typeof(repair->'type') IS DISTINCT FROM 'string' OR
        jsonb_typeof(repair->'returnDate') IS DISTINCT FROM 'string' THEN RETURN NULL; END IF;
      repair_id:=repair->>'id';
      IF repair_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' OR
        repair->>'type' NOT IN ('legal','commercial','paid','replacement','other') OR
        NOT mg_doc_lab.valid_civil_date(repair->>'returnDate') THEN RETURN NULL; END IF;
      IF repair?'amount' THEN
        IF jsonb_typeof(repair->'amount') IS DISTINCT FROM 'number' OR
          (repair->>'amount') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' THEN RETURN NULL; END IF;
      END IF;
      SELECT count(*) INTO repair_count FROM jsonb_array_elements(next_repairs) r WHERE r->>'id'=repair_id;
      IF entry.key='add_repair' THEN
        IF jsonb_array_length(next_repairs)>=500 OR repair_count<>0 THEN RETURN NULL; END IF;
        next_repairs:=next_repairs||jsonb_build_array(repair);
        journal:=journal||jsonb_build_array(jsonb_build_object('key','repair_added','repairId',repair_id,'type',repair->>'type'));
      ELSE
        IF repair_count<>1 THEN RETURN NULL; END IF;
        SELECT r INTO previous_repair FROM jsonb_array_elements(next_repairs) r WHERE r->>'id'=repair_id;
        -- This lab understands only these fields. Never discard unknown historical metadata.
        IF previous_repair-ARRAY['id','type','returnDate','amount']::text[]<>'{}'::jsonb OR previous_repair=repair THEN RETURN NULL; END IF;
        SELECT coalesce(jsonb_agg(CASE WHEN r.value->>'id'=repair_id THEN repair ELSE r.value END ORDER BY r.ordinality),'[]'::jsonb)
          INTO next_repairs FROM jsonb_array_elements(next_repairs) WITH ORDINALITY r(value,ordinality);
        journal:=journal||jsonb_build_array(jsonb_build_object('key','repair_edited','repairId',repair_id,'type',repair->>'type'));
      END IF;
    ELSIF entry.key='remove_repair' THEN
      IF jsonb_typeof(entry.value) IS DISTINCT FROM 'string' THEN RETURN NULL; END IF;
      repair_id:=entry.value#>>'{}';
      IF repair_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
      SELECT count(*) INTO repair_count FROM jsonb_array_elements(next_repairs) r WHERE r->>'id'=repair_id;
      IF repair_count<>1 THEN RETURN NULL; END IF;
      SELECT r INTO previous_repair FROM jsonb_array_elements(next_repairs) r WHERE r->>'id'=repair_id;
      SELECT coalesce(jsonb_agg(r.value ORDER BY r.ordinality),'[]'::jsonb)
        INTO next_repairs FROM jsonb_array_elements(next_repairs) WITH ORDINALITY r(value,ordinality)
        WHERE r.value->>'id' IS DISTINCT FROM repair_id;
      journal:=journal||jsonb_build_array(jsonb_build_object('key','repair_removed','repairId',repair_id,'type',previous_repair->>'type'));
    ELSE RETURN NULL; END IF;
  END LOOP;
  IF journal='[]'::jsonb THEN RETURN NULL; END IF;
  UPDATE mg_doc_lab.warranty_records SET revision=old_row.revision+1,
    price=next_price,purchase_date=next_purchase,order_date=next_order,order_number=next_number,repairs=next_repairs
    WHERE id=p_item AND revision=p_revision RETURNING * INTO new_row;
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO mg_doc_lab.warranty_history(item_id,revision,actor_id,changes)
    VALUES(p_item,new_row.revision,p_actor,journal);
  RETURN to_jsonb(new_row);
END $itemfn$;

-- Document links are journaled without copying filenames, content, or paths.
-- Existing untracked laboratory objects retain their previous test behavior.
ALTER POLICY link_create ON mg_doc_lab.links WITH CHECK (
  mg_doc_lab.can_manage_link(document_id,item_id,scope_key) AND
  NOT EXISTS (SELECT 1 FROM mg_doc_lab.warranty_records w WHERE w.id=links.item_id));
ALTER POLICY link_remove ON mg_doc_lab.links USING (
  mg_doc_lab.can_manage_link(document_id,item_id,scope_key) AND
  NOT EXISTS (SELECT 1 FROM mg_doc_lab.warranty_records w WHERE w.id=links.item_id));

CREATE FUNCTION mg_doc_lab.save_item_document_link(p_actor uuid,p_item uuid,p_revision bigint,p_document uuid,p_attach boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $itemfn$
DECLARE
  old_row mg_doc_lab.warranty_records%ROWTYPE; new_row mg_doc_lab.warranty_records%ROWTYPE;
  i mg_doc_lab.items%ROWTYPE; d mg_doc_lab.documents%ROWTYPE; role_name text;
BEGIN
  IF p_revision IS NULL OR p_revision<0 OR p_revision>=9007199254740991 OR p_attach IS NULL
    OR NOT mg_doc_lab.lock_managed_active_item(p_actor,p_item) THEN RETURN NULL; END IF;
  SELECT * INTO i FROM mg_doc_lab.items WHERE id=p_item;
  SELECT * INTO d FROM mg_doc_lab.documents WHERE id=p_document FOR SHARE;
  IF NOT FOUND OR d.trashed_at IS NOT NULL OR d.scope_key<>i.scope_key THEN RETURN NULL; END IF;
  IF d.household_id IS NULL THEN
    IF d.owner_id IS DISTINCT FROM p_actor THEN RETURN NULL; END IF;
  ELSE
    SELECT m.role INTO role_name FROM mg_doc_lab.members m
      WHERE m.household_id=d.household_id AND m.user_id=p_actor FOR SHARE;
    IF NOT FOUND OR NOT (role_name IN ('owner','admin') OR (role_name='member' AND d.owner_id=p_actor)) THEN RETURN NULL; END IF;
  END IF;
  SELECT * INTO old_row FROM mg_doc_lab.warranty_records WHERE id=p_item FOR UPDATE;
  IF NOT FOUND OR old_row.revision<>p_revision THEN RETURN NULL; END IF;
  IF p_attach THEN
    INSERT INTO mg_doc_lab.links(document_id,item_id,scope_key) VALUES(p_document,p_item,i.scope_key) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM mg_doc_lab.links WHERE document_id=p_document AND item_id=p_item;
  END IF;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE mg_doc_lab.warranty_records SET revision=old_row.revision+1
    WHERE id=p_item AND revision=p_revision RETURNING * INTO new_row;
  IF NOT FOUND THEN RAISE EXCEPTION 'Revision changed during locked link mutation'; END IF;
  INSERT INTO mg_doc_lab.warranty_history(item_id,revision,actor_id,changes) VALUES
    (p_item,new_row.revision,p_actor,jsonb_build_array(jsonb_build_object(
      'key',CASE WHEN p_attach THEN 'document_attached' ELSE 'document_detached' END,'documentId',p_document)));
  RETURN to_jsonb(new_row);
END $itemfn$;
REVOKE EXECUTE ON FUNCTION mg_doc_lab.lock_managed_active_item(uuid,uuid),
  mg_doc_lab.save_item_fields(uuid,uuid,bigint,jsonb),
  mg_doc_lab.save_item_document_link(uuid,uuid,bigint,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_doc_lab.lock_managed_active_item(uuid,uuid),
  mg_doc_lab.save_item_fields(uuid,uuid,bigint,jsonb),
  mg_doc_lab.save_item_document_link(uuid,uuid,bigint,uuid,boolean) TO service_role;


-- LAB ONLY: tracked item trash/restoration shares the same revision and journal.
-- Mark tracked items independently of RLS visibility, including while trashed.
ALTER TABLE mg_doc_lab.items ADD COLUMN journaled boolean NOT NULL DEFAULT false;
CREATE FUNCTION mg_doc_lab.mark_journaled_item() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $journal$
BEGIN
  UPDATE mg_doc_lab.items SET journaled=true WHERE id=NEW.id;
  RETURN NEW;
END $journal$;
REVOKE EXECUTE ON FUNCTION mg_doc_lab.mark_journaled_item() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_doc_lab.mark_journaled_item() TO service_role;
CREATE TRIGGER mark_journaled_item AFTER INSERT ON mg_doc_lab.warranty_records
  FOR EACH ROW EXECUTE FUNCTION mg_doc_lab.mark_journaled_item();
ALTER POLICY item_trash ON mg_doc_lab.items
  USING (NOT journaled AND mg_doc_lab.can_manage_scope(owner_id,household_id))
  WITH CHECK (NOT journaled AND mg_doc_lab.can_manage_scope(owner_id,household_id));
-- The existing items SELECT policy exposes trashed rows only to managers.
-- A tracked object's managers must be able to read its revision to restore it.
ALTER POLICY warranty_record_read ON mg_doc_lab.warranty_records
  USING (EXISTS (SELECT 1 FROM mg_doc_lab.items i WHERE i.id=warranty_records.id));
ALTER POLICY warranty_history_read ON mg_doc_lab.warranty_history
  USING (EXISTS (SELECT 1 FROM mg_doc_lab.items i WHERE i.id=warranty_history.item_id));

CREATE FUNCTION mg_doc_lab.save_tracked_item_trash(p_actor uuid,p_item uuid,p_revision bigint,p_trash boolean,p_expected_trash timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $journal$
DECLARE
  i mg_doc_lab.items%ROWTYPE; old_row mg_doc_lab.warranty_records%ROWTYPE;
  new_row mg_doc_lab.warranty_records%ROWTYPE; role_name text; actual_trash timestamptz;
BEGIN
  IF p_actor IS NULL OR p_revision IS NULL OR p_revision<0 OR p_revision>=9007199254740991 OR p_trash IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO i FROM mg_doc_lab.items WHERE id=p_item FOR UPDATE;
  IF NOT FOUND OR NOT i.journaled OR i.trashed_at IS DISTINCT FROM p_expected_trash THEN RETURN NULL; END IF;
  IF (p_trash AND i.trashed_at IS NOT NULL) OR (NOT p_trash AND i.trashed_at IS NULL) THEN RETURN NULL; END IF;
  IF i.household_id IS NULL THEN
    IF i.owner_id IS DISTINCT FROM p_actor THEN RETURN NULL; END IF;
  ELSE
    SELECT m.role INTO role_name FROM mg_doc_lab.members m
      WHERE m.household_id=i.household_id AND m.user_id=p_actor FOR SHARE;
    IF NOT FOUND OR NOT (role_name IN ('owner','admin') OR (role_name='member' AND i.owner_id=p_actor)) THEN RETURN NULL; END IF;
  END IF;
  SELECT * INTO old_row FROM mg_doc_lab.warranty_records WHERE id=p_item FOR UPDATE;
  IF NOT FOUND OR old_row.revision<>p_revision THEN RETURN NULL; END IF;
  UPDATE mg_doc_lab.items SET trashed_at=CASE WHEN p_trash THEN statement_timestamp() ELSE NULL END
    WHERE id=p_item RETURNING trashed_at INTO actual_trash;
  UPDATE mg_doc_lab.warranty_records SET revision=old_row.revision+1 WHERE id=p_item AND revision=p_revision RETURNING * INTO new_row;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tracked item revision changed while locked'; END IF;
  INSERT INTO mg_doc_lab.warranty_history(item_id,revision,actor_id,changes)
    VALUES(p_item,new_row.revision,p_actor,jsonb_build_array(jsonb_build_object('key',CASE WHEN p_trash THEN 'item_trashed' ELSE 'item_restored' END)));
  RETURN jsonb_build_object('id',p_item,'revision',new_row.revision,'trashed_at',actual_trash);
END $journal$;
REVOKE EXECUTE ON FUNCTION mg_doc_lab.save_tracked_item_trash(uuid,uuid,bigint,boolean,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_doc_lab.save_tracked_item_trash(uuid,uuid,bigint,boolean,timestamptz) TO service_role;


-- LAB ONLY. Atomic admission control for paid receipt operations.
-- All values are synthetic admission units, NOT currency, tokens or plan benefits.
-- No paid provider is contacted by this laboratory.
CREATE TABLE mg_doc_lab.ai_budget_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  enabled boolean NOT NULL DEFAULT false,
  account_daily integer NOT NULL CHECK(account_daily BETWEEN 1 AND 1000000),
  account_monthly integer NOT NULL CHECK(account_monthly BETWEEN account_daily AND 1000000),
  household_daily integer NOT NULL CHECK(household_daily BETWEEN 1 AND 1000000),
  household_monthly integer NOT NULL CHECK(household_monthly BETWEEN household_daily AND 1000000),
  global_daily integer NOT NULL CHECK(global_daily BETWEEN 1 AND 1000000),
  global_monthly integer NOT NULL CHECK(global_monthly BETWEEN global_daily AND 1000000)
);
CREATE TABLE mg_doc_lab.ai_budget_operations (
  operation text PRIMARY KEY CHECK(operation IN ('extract','summary','pilot','photo')),
  enabled boolean NOT NULL DEFAULT false,
  units integer NOT NULL CHECK(units BETWEEN 1 AND 1000000),
  max_payload integer NOT NULL CHECK(max_payload BETWEEN 1 AND 10000000)
);
-- Synthetic trusted entitlements. Real deployment must consult the effective
-- paid plan, verified actor, consent, and operation-specific authorization.
CREATE TABLE mg_doc_lab.ai_budget_accounts (
  user_id uuid PRIMARY KEY,
  consent boolean NOT NULL DEFAULT false,
  pilot_enabled boolean NOT NULL DEFAULT false,
  photo_enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE mg_doc_lab.ai_budget_plans (
  household_id uuid PRIMARY KEY REFERENCES mg_doc_lab.households(id) ON DELETE RESTRICT,
  plan text NOT NULL CHECK(plan IN ('gratuit','solo','famille','titane'))
);
CREATE TABLE mg_doc_lab.ai_budget_reservations (
  request_id uuid PRIMARY KEY,
  actor_id uuid NOT NULL,
  household_id uuid REFERENCES mg_doc_lab.households(id) ON DELETE RESTRICT,
  operation text NOT NULL CHECK(operation IN ('extract','summary','pilot','photo')),
  units integer NOT NULL CHECK(units BETWEEN 1 AND 1000000),
  reserved_at timestamptz NOT NULL,
  budget_day date NOT NULL,
  budget_month date NOT NULL,
  CHECK(budget_day=(reserved_at AT TIME ZONE 'UTC')::date),
  CHECK(budget_month=date_trunc('month',reserved_at AT TIME ZONE 'UTC')::date)
);
CREATE INDEX ai_budget_month_lookup ON mg_doc_lab.ai_budget_reservations(budget_month,budget_day);
CREATE INDEX ai_budget_actor_lookup ON mg_doc_lab.ai_budget_reservations(actor_id,budget_month);
CREATE INDEX ai_budget_household_lookup ON mg_doc_lab.ai_budget_reservations(household_id,budget_month);
ALTER TABLE mg_doc_lab.ai_budget_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE mg_doc_lab.ai_budget_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE mg_doc_lab.ai_budget_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE mg_doc_lab.ai_budget_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE mg_doc_lab.ai_budget_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mg_doc_lab.ai_budget_policy,mg_doc_lab.ai_budget_operations,mg_doc_lab.ai_budget_accounts,
  mg_doc_lab.ai_budget_plans,mg_doc_lab.ai_budget_reservations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON mg_doc_lab.ai_budget_policy,mg_doc_lab.ai_budget_operations,
  mg_doc_lab.ai_budget_accounts,mg_doc_lab.ai_budget_plans TO service_role;
GRANT SELECT,INSERT ON mg_doc_lab.ai_budget_reservations TO service_role;

CREATE FUNCTION mg_doc_lab.reserve_ai_budget(
  p_actor uuid,p_household uuid,p_request uuid,p_operation text,p_payload integer
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $budget$
DECLARE
  policy mg_doc_lab.ai_budget_policy%ROWTYPE;
  op mg_doc_lab.ai_budget_operations%ROWTYPE;
  entitlement mg_doc_lab.ai_budget_accounts%ROWTYPE;
  plan_name text;
  role_name text;
  instant timestamptz;
  day_key date;
  month_key date;
  global_day_used bigint;
  global_month_used bigint;
  account_day_used bigint;
  account_month_used bigint;
  household_day_used bigint;
  household_month_used bigint;
BEGIN
  IF p_actor IS NULL OR p_request IS NULL OR p_operation IS NULL OR p_payload IS NULL OR p_payload<1 THEN
    RETURN jsonb_build_object('status','denied'); END IF;
  -- Single transaction lock serializes all budget admissions and policy
  -- changes. It is never held while calling an AI provider.
  SELECT * INTO policy FROM mg_doc_lab.ai_budget_policy WHERE singleton FOR UPDATE;
  IF NOT FOUND OR NOT policy.enabled THEN RETURN jsonb_build_object('status','denied'); END IF;
  SELECT * INTO op FROM mg_doc_lab.ai_budget_operations WHERE operation=p_operation FOR SHARE;
  IF NOT FOUND OR NOT op.enabled OR p_payload>op.max_payload THEN RETURN jsonb_build_object('status','denied'); END IF;
  SELECT * INTO entitlement FROM mg_doc_lab.ai_budget_accounts WHERE user_id=p_actor FOR SHARE;
  IF NOT FOUND OR NOT entitlement.consent THEN RETURN jsonb_build_object('status','denied'); END IF;
  IF p_operation IN ('pilot','photo') THEN
    IF p_household IS NOT NULL OR NOT entitlement.pilot_enabled
      OR (p_operation='photo' AND NOT entitlement.photo_enabled)
    THEN RETURN jsonb_build_object('status','denied'); END IF;
  ELSE
    IF p_household IS NULL THEN RETURN jsonb_build_object('status','denied'); END IF;
    SELECT m.role INTO role_name FROM mg_doc_lab.members m
      WHERE m.household_id=p_household AND m.user_id=p_actor FOR SHARE;
    IF NOT FOUND OR role_name NOT IN ('owner','admin','member') THEN RETURN jsonb_build_object('status','denied'); END IF;
    SELECT p.plan INTO plan_name FROM mg_doc_lab.ai_budget_plans p WHERE p.household_id=p_household FOR SHARE;
    IF NOT FOUND OR plan_name NOT IN ('solo','famille','titane') THEN RETURN jsonb_build_object('status','denied'); END IF;
  END IF;
  -- A replay is never permission to call the provider again. Use the same
  -- generic denial for foreign request IDs, so the caller learns nothing.
  IF EXISTS(SELECT 1 FROM mg_doc_lab.ai_budget_reservations r WHERE r.request_id=p_request)
    THEN RETURN jsonb_build_object('status','denied'); END IF;
  instant:=clock_timestamp();
  day_key:=(instant AT TIME ZONE 'UTC')::date;
  month_key:=date_trunc('month',instant AT TIME ZONE 'UTC')::date;
  SELECT
    coalesce(sum(r.units) FILTER (WHERE r.budget_day=day_key),0),
    coalesce(sum(r.units),0),
    coalesce(sum(r.units) FILTER (WHERE r.actor_id=p_actor AND r.budget_day=day_key),0),
    coalesce(sum(r.units) FILTER (WHERE r.actor_id=p_actor),0),
    coalesce(sum(r.units) FILTER (WHERE r.household_id=p_household AND r.budget_day=day_key),0),
    coalesce(sum(r.units) FILTER (WHERE r.household_id=p_household),0)
  INTO global_day_used,global_month_used,account_day_used,account_month_used,household_day_used,household_month_used
  FROM mg_doc_lab.ai_budget_reservations r WHERE r.budget_month=month_key;
  IF global_day_used+op.units>policy.global_daily OR global_month_used+op.units>policy.global_monthly
    OR account_day_used+op.units>policy.account_daily OR account_month_used+op.units>policy.account_monthly
    OR (p_household IS NOT NULL AND (household_day_used+op.units>policy.household_daily
          OR household_month_used+op.units>policy.household_monthly))
  THEN RETURN jsonb_build_object('status','denied'); END IF;
  INSERT INTO mg_doc_lab.ai_budget_reservations(request_id,actor_id,household_id,operation,units,reserved_at,budget_day,budget_month)
    VALUES(p_request,p_actor,p_household,p_operation,op.units,instant,day_key,month_key);
  RETURN jsonb_build_object('status','reserved','requestId',p_request,'units',op.units);
END $budget$;
REVOKE EXECUTE ON FUNCTION mg_doc_lab.reserve_ai_budget(uuid,uuid,uuid,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_doc_lab.reserve_ai_budget(uuid,uuid,uuid,text,integer) TO service_role;


-- LAB ONLY: expose the exact item revision to authorized trash readers.
-- security_invoker applies both item and warranty-record RLS to the join.
CREATE VIEW mg_doc_lab.item_trash_revision WITH (security_invoker = true) AS
  SELECT i.id,i.name,i.household_id,i.trashed_at,i.journaled,w.revision
  FROM mg_doc_lab.items i LEFT JOIN mg_doc_lab.warranty_records w ON w.id=i.id
  WHERE i.trashed_at IS NOT NULL;
REVOKE ALL ON mg_doc_lab.item_trash_revision FROM PUBLIC,anon,authenticated;
GRANT SELECT ON mg_doc_lab.item_trash_revision TO authenticated;


-- LAB ONLY: immutable synthetic provenance and approval for a copy rehearsal.
-- An external trusted operator must verify provenance and approval; the
-- presence of a path or a matching SHA-256 is NOT proof of ownership.
CREATE TABLE mg_doc_lab.legacy_copy_manifest (
  id uuid PRIMARY KEY,
  source_key text NOT NULL UNIQUE CHECK(source_key ~ '^originals/[a-f0-9-]{36}[.]pdf$'),
  document_id uuid NOT NULL UNIQUE,
  owner_id uuid NOT NULL,
  household_id uuid REFERENCES mg_doc_lab.households(id) ON DELETE RESTRICT,
  original_name text NOT NULL CHECK(length(trim(original_name)) BETWEEN 1 AND 255 AND original_name !~* '[.]ocr[.]txt$'),
  byte_size bigint NOT NULL CHECK(byte_size BETWEEN 1 AND 8388608),
  sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
  evidence_id uuid NOT NULL,
  approved boolean NOT NULL DEFAULT false,
  -- Approval explicitly permits publication in the independent library.
  -- If an optional target has changed, do not force or silently retry its link.
  item_id uuid,
  item_revision bigint,
  CHECK((item_id IS NULL AND item_revision IS NULL) OR
    (item_id IS NOT NULL AND item_revision IS NOT NULL AND item_revision BETWEEN 0 AND 9007199254740990))
);
CREATE TABLE mg_doc_lab.legacy_copy_receipts (
  manifest_id uuid PRIMARY KEY REFERENCES mg_doc_lab.legacy_copy_manifest(id) ON DELETE RESTRICT,
  token uuid NOT NULL UNIQUE,
  actor_id uuid NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  published_at timestamptz,
  outcome text CHECK(outcome IN ('linked','independent')),
  CHECK((published_at IS NULL AND outcome IS NULL) OR (published_at IS NOT NULL AND outcome IS NOT NULL))
);
ALTER TABLE mg_doc_lab.legacy_copy_manifest ENABLE ROW LEVEL SECURITY;
ALTER TABLE mg_doc_lab.legacy_copy_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mg_doc_lab.legacy_copy_manifest,mg_doc_lab.legacy_copy_receipts FROM PUBLIC,anon,authenticated,service_role;
-- Evidence/approval rows cannot be altered by the rehearsal worker. No deletes.
GRANT SELECT,INSERT ON mg_doc_lab.legacy_copy_manifest TO service_role;
GRANT SELECT,INSERT,UPDATE(published_at,outcome) ON mg_doc_lab.legacy_copy_receipts TO service_role;

CREATE FUNCTION mg_doc_lab.lock_legacy_copy_scope(p_actor uuid,p_owner uuid,p_household uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $copy$
DECLARE role_name text;
BEGIN
  IF p_actor IS NULL OR p_owner IS NULL THEN RETURN false; END IF;
  IF p_household IS NULL THEN RETURN p_actor=p_owner; END IF;
  SELECT m.role INTO role_name FROM mg_doc_lab.members m
    WHERE m.household_id=p_household AND m.user_id=p_actor FOR SHARE;
  RETURN FOUND AND (role_name IN ('owner','admin') OR (role_name='member' AND p_actor=p_owner));
END $copy$;

CREATE FUNCTION mg_doc_lab.claim_legacy_copy(p_actor uuid,p_manifest uuid,p_token uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $copy$
DECLARE m mg_doc_lab.legacy_copy_manifest%ROWTYPE; r mg_doc_lab.legacy_copy_receipts%ROWTYPE;
BEGIN
  IF p_token IS NULL THEN RETURN NULL; END IF;
  -- The manifest is immutable. Its lock serializes claims for one source.
  -- The restricted service role cannot lock the manifest FOR UPDATE without
  -- UPDATE privileges, so use an advisory xact lock keyed by the manifest UUID.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_manifest::text,0));
  SELECT * INTO m FROM mg_doc_lab.legacy_copy_manifest WHERE id=p_manifest;
  IF NOT FOUND OR NOT m.approved OR NOT mg_doc_lab.lock_legacy_copy_scope(p_actor,m.owner_id,m.household_id) THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('document:'||m.document_id::text,0));
  SELECT * INTO r FROM mg_doc_lab.legacy_copy_receipts WHERE manifest_id=p_manifest;
  IF FOUND THEN
    IF r.token IS DISTINCT FROM p_token OR r.actor_id IS DISTINCT FROM p_actor THEN RETURN NULL; END IF;
  ELSE
    IF EXISTS(SELECT 1 FROM mg_doc_lab.documents d WHERE d.id=m.document_id)
       OR EXISTS(SELECT 1 FROM mg_doc_lab.upload_intents u WHERE u.id=m.document_id) THEN RETURN NULL; END IF;
    INSERT INTO mg_doc_lab.legacy_copy_receipts(manifest_id,token,actor_id) VALUES(m.id,p_token,p_actor)
      ON CONFLICT DO NOTHING RETURNING * INTO r;
    IF NOT FOUND THEN RETURN NULL; END IF;
  END IF;
  RETURN jsonb_build_object('documentId',m.document_id,'sourceKey',m.source_key,'byteSize',m.byte_size,'sha256',m.sha256,'outcome',r.outcome);
END $copy$;

-- Called only after the trusted server has re-read source and destination and
-- verified exact bytes. Copy publication and any approved current link share
-- one transaction. An outdated/trashed target stays unlinked, never reassigned.
CREATE FUNCTION mg_doc_lab.finish_legacy_copy(p_actor uuid,p_manifest uuid,p_token uuid,p_size bigint,p_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $copy$
DECLARE m mg_doc_lab.legacy_copy_manifest%ROWTYPE; r mg_doc_lab.legacy_copy_receipts%ROWTYPE;
  linked jsonb; outcome_name text; existing_doc mg_doc_lab.documents%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_manifest::text,0));
  SELECT * INTO m FROM mg_doc_lab.legacy_copy_manifest WHERE id=p_manifest;
  IF NOT FOUND OR NOT m.approved OR p_size IS DISTINCT FROM m.byte_size OR p_hash IS DISTINCT FROM m.sha256
    OR NOT mg_doc_lab.lock_legacy_copy_scope(p_actor,m.owner_id,m.household_id) THEN RETURN NULL; END IF;
  SELECT * INTO r FROM mg_doc_lab.legacy_copy_receipts WHERE manifest_id=p_manifest FOR UPDATE;
  IF NOT FOUND OR r.actor_id IS DISTINCT FROM p_actor OR r.token IS DISTINCT FROM p_token THEN RETURN NULL; END IF;
  IF r.published_at IS NOT NULL THEN
    SELECT * INTO existing_doc FROM mg_doc_lab.documents WHERE id=m.document_id;
    IF NOT FOUND OR existing_doc.owner_id IS DISTINCT FROM m.owner_id OR existing_doc.household_id IS DISTINCT FROM m.household_id
      OR existing_doc.sha256<>m.sha256 OR existing_doc.byte_size<>m.byte_size THEN RETURN NULL; END IF;
    -- Return prior outcome, not a second link or a restoration.
    RETURN jsonb_build_object('documentId',m.document_id,'outcome',r.outcome);
  END IF;
  IF EXISTS(SELECT 1 FROM mg_doc_lab.upload_intents u WHERE u.id=m.document_id) THEN RETURN NULL; END IF;
  INSERT INTO mg_doc_lab.documents(id,owner_id,household_id,original_name,byte_size,sha256)
    VALUES(m.document_id,m.owner_id,m.household_id,m.original_name,m.byte_size,m.sha256)
    ON CONFLICT(id) DO NOTHING;
  IF NOT FOUND THEN RETURN NULL; END IF;
  outcome_name:='independent';
  IF m.item_id IS NOT NULL AND EXISTS(
    SELECT 1 FROM mg_doc_lab.items i WHERE i.id=m.item_id
      AND i.owner_id=m.owner_id AND i.household_id IS NOT DISTINCT FROM m.household_id
  ) THEN
    linked:=mg_doc_lab.save_item_document_link(p_actor,m.item_id,m.item_revision,m.document_id,true);
    IF linked IS NOT NULL THEN outcome_name:='linked'; END IF;
  END IF;
  UPDATE mg_doc_lab.legacy_copy_receipts SET published_at=statement_timestamp(),outcome=outcome_name WHERE manifest_id=m.id;
  RETURN jsonb_build_object('documentId',m.document_id,'outcome',outcome_name);
END $copy$;
REVOKE EXECUTE ON FUNCTION mg_doc_lab.lock_legacy_copy_scope(uuid,uuid,uuid),
  mg_doc_lab.claim_legacy_copy(uuid,uuid,uuid),mg_doc_lab.finish_legacy_copy(uuid,uuid,uuid,bigint,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_doc_lab.lock_legacy_copy_scope(uuid,uuid,uuid),
  mg_doc_lab.claim_legacy_copy(uuid,uuid,uuid),mg_doc_lab.finish_legacy_copy(uuid,uuid,uuid,bigint,text) TO service_role;


-- LAB ONLY. Media type is immutable metadata determined by the trusted worker.
ALTER TABLE mg_doc_lab.documents ADD COLUMN media_type text NOT NULL DEFAULT 'application/pdf'
  CHECK(media_type IN ('application/pdf','image/jpeg','image/png','image/webp','image/heic','image/heif'));
-- Existing SELECT * views have a fixed column list. Expose the appended
-- media type explicitly without changing their security-invoker semantics.
CREATE OR REPLACE VIEW mg_doc_lab.library WITH (security_invoker = true) AS
  SELECT * FROM mg_doc_lab.documents WHERE trashed_at IS NULL;
CREATE OR REPLACE VIEW mg_doc_lab.document_trash WITH (security_invoker = true) AS
  SELECT * FROM mg_doc_lab.documents WHERE trashed_at IS NOT NULL;

-- LAB ONLY. New original upload and optional association with one revision.
-- The old fixture protocol remains separately testable and cannot publish
-- these intents. No actual application schema or storage bucket is changed.
ALTER TABLE mg_doc_lab.upload_intents
  ADD COLUMN protocol text NOT NULL DEFAULT 'classic' CHECK(protocol IN ('classic','v2')),
  ADD COLUMN media_type text NOT NULL DEFAULT 'application/pdf' CHECK(media_type IN ('application/pdf','image/jpeg','image/png','image/webp','image/heic','image/heif')),
  ADD COLUMN target_item uuid,
  ADD COLUMN target_revision bigint CHECK(target_revision BETWEEN 0 AND 9007199254740990),
  ADD COLUMN allow_independent boolean NOT NULL DEFAULT false,
  ADD COLUMN outcome text CHECK(outcome IN ('linked','independent')),
  ADD COLUMN linked_revision bigint CHECK(linked_revision BETWEEN 1 AND 9007199254740991),
  ADD COLUMN review_required_at timestamptz,
  ADD COLUMN reviewed_at timestamptz,
  ADD CONSTRAINT v2_target_pair CHECK((target_item IS NULL)=(target_revision IS NULL)),
  ADD CONSTRAINT v2_receipt_state CHECK(
    (protocol='classic' AND media_type='application/pdf' AND target_item IS NULL AND NOT allow_independent AND outcome IS NULL AND linked_revision IS NULL AND review_required_at IS NULL AND reviewed_at IS NULL)
    OR
    (protocol='v2' AND (target_item IS NOT NULL OR allow_independent)
      AND (reviewed_at IS NULL OR (review_required_at IS NOT NULL AND reviewed_at>=review_required_at AND outcome='independent'))
      AND ((published_at IS NULL AND outcome IS NULL AND linked_revision IS NULL AND reviewed_at IS NULL)
        OR (published_at IS NOT NULL AND outcome IS NOT NULL
          AND ((outcome='linked' AND linked_revision IS NOT NULL AND target_item IS NOT NULL)
            OR (outcome='independent' AND linked_revision IS NULL AND (allow_independent OR reviewed_at IS NOT NULL)))))));
-- A trusted worker may create an intent and finalize its receipt; it cannot
-- replace its owner, scope, fingerprint, target or initial fallback decision.
REVOKE UPDATE ON mg_doc_lab.upload_intents FROM service_role;
GRANT UPDATE(published_at,outcome,linked_revision,review_required_at,reviewed_at) ON mg_doc_lab.upload_intents TO service_role;

CREATE FUNCTION mg_doc_lab.claim_upload_v2(
  p_actor uuid,p_id uuid,p_token uuid,p_household uuid,p_name text,
  p_size bigint,p_hash text,p_item uuid,p_revision bigint,p_allow_independent boolean,
  p_media text DEFAULT 'application/pdf'
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $newupload$
DECLARE intent mg_doc_lab.upload_intents%ROWTYPE; i mg_doc_lab.items%ROWTYPE; rev bigint;
BEGIN
  IF p_actor IS NULL OR p_id IS NULL OR p_token IS NULL OR p_name IS NULL
    OR length(trim(p_name)) NOT BETWEEN 1 AND 255
    OR p_media IS NULL OR NOT (
      (p_media='application/pdf' AND p_name ~* '[.]pdf$') OR
      (p_media='image/jpeg' AND p_name ~* '[.]jpe?g$') OR
      (p_media='image/png' AND p_name ~* '[.]png$') OR
      (p_media='image/webp' AND p_name ~* '[.]webp$') OR
      (p_media='image/heic' AND p_name ~* '[.]heic$') OR
      (p_media='image/heif' AND p_name ~* '[.]heif$'))
    OR p_name ~ '[[:cntrl:]]' OR position('/' IN p_name)>0 OR position(chr(92) IN p_name)>0
    OR p_size IS NULL OR p_size NOT BETWEEN 1 AND 8388608
    OR p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$'
    OR p_allow_independent IS NULL OR ((p_item IS NULL)<>(p_revision IS NULL))
    OR (p_revision IS NOT NULL AND p_revision NOT BETWEEN 0 AND 9007199254740990)
    OR (p_item IS NULL AND NOT p_allow_independent)
    THEN RETURN NULL; END IF;
  -- Same opaque destination namespace as the classic uploader and the copy
  -- rehearsal. The lock is short-lived, not held while transferring bytes.
  PERFORM pg_advisory_xact_lock(hashtextextended('document:'||p_id::text,0));
  IF NOT mg_doc_lab.lock_legacy_copy_scope(p_actor,p_actor,p_household) THEN RETURN NULL; END IF;
  SELECT * INTO intent FROM mg_doc_lab.upload_intents WHERE id=p_id;
  IF FOUND THEN
    IF intent.protocol<>'v2' OR intent.owner_id IS DISTINCT FROM p_actor
      OR intent.token IS DISTINCT FROM p_token OR intent.household_id IS DISTINCT FROM p_household
      OR intent.original_name IS DISTINCT FROM p_name OR intent.media_type IS DISTINCT FROM p_media OR intent.byte_size IS DISTINCT FROM p_size
      OR intent.sha256 IS DISTINCT FROM p_hash OR intent.target_item IS DISTINCT FROM p_item
      OR intent.target_revision IS DISTINCT FROM p_revision OR intent.allow_independent IS DISTINCT FROM p_allow_independent
      THEN RETURN NULL; END IF;
    RETURN jsonb_build_object('documentId',intent.id,'outcome',intent.outcome);
  END IF;
  IF EXISTS(SELECT 1 FROM mg_doc_lab.documents d WHERE d.id=p_id)
    OR EXISTS(SELECT 1 FROM mg_doc_lab.legacy_copy_manifest m WHERE m.document_id=p_id)
    THEN RETURN NULL; END IF;
  IF p_item IS NOT NULL THEN
    IF NOT mg_doc_lab.lock_managed_active_item(p_actor,p_item) THEN RETURN NULL; END IF;
    SELECT * INTO i FROM mg_doc_lab.items WHERE id=p_item;
    IF NOT i.journaled OR i.household_id IS DISTINCT FROM p_household
      OR (p_household IS NULL AND i.owner_id IS DISTINCT FROM p_actor) THEN RETURN NULL; END IF;
    SELECT revision INTO rev FROM mg_doc_lab.warranty_records WHERE id=p_item FOR SHARE;
    IF NOT FOUND OR rev IS DISTINCT FROM p_revision THEN RETURN NULL; END IF;
  END IF;
  INSERT INTO mg_doc_lab.upload_intents(id,token,owner_id,household_id,original_name,byte_size,sha256,protocol,target_item,target_revision,allow_independent,media_type)
    VALUES(p_id,p_token,p_actor,p_household,p_name,p_size,p_hash,'v2',p_item,p_revision,p_allow_independent,p_media)
    ON CONFLICT DO NOTHING RETURNING * INTO intent;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('documentId',intent.id,'outcome',NULL);
END $newupload$;

-- Server only, following a read-back comparison of exact original bytes.
-- The pending bytes survive all refusals. An explicit independent fallback
-- at reservation time is required; a stale link is never silently reassigned.
CREATE FUNCTION mg_doc_lab.finish_upload_v2(
  p_actor uuid,p_id uuid,p_token uuid,p_size bigint,p_hash text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $newupload$
DECLARE intent mg_doc_lab.upload_intents%ROWTYPE; i mg_doc_lab.items%ROWTYPE;
  rev bigint; can_link boolean:=false; linked jsonb; outcome_name text; existing_doc mg_doc_lab.documents%ROWTYPE;
BEGIN
  IF p_actor IS NULL OR p_id IS NULL OR p_token IS NULL THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('document:'||p_id::text,0));
  SELECT * INTO intent FROM mg_doc_lab.upload_intents WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR intent.protocol<>'v2' OR intent.owner_id IS DISTINCT FROM p_actor
    OR intent.token IS DISTINCT FROM p_token OR intent.byte_size IS DISTINCT FROM p_size
    OR intent.sha256 IS DISTINCT FROM p_hash
    OR NOT mg_doc_lab.lock_legacy_copy_scope(p_actor,intent.owner_id,intent.household_id)
    THEN RETURN NULL; END IF;
  IF intent.published_at IS NOT NULL THEN
    SELECT * INTO existing_doc FROM mg_doc_lab.documents WHERE id=p_id;
    IF NOT FOUND OR existing_doc.owner_id IS DISTINCT FROM intent.owner_id
      OR existing_doc.household_id IS DISTINCT FROM intent.household_id
      OR existing_doc.sha256<>intent.sha256 OR existing_doc.byte_size<>intent.byte_size
      OR existing_doc.original_name<>intent.original_name OR existing_doc.media_type<>intent.media_type THEN RETURN NULL; END IF;
    -- Historical publication receipt only, not a guarantee of current link
    -- or active status. Never relink or restore on retry.
    RETURN jsonb_build_object('status','published','documentId',intent.id,'outcome',intent.outcome,'linkedRevision',intent.linked_revision);
  END IF;
  IF intent.review_required_at IS NOT NULL THEN
    RETURN jsonb_build_object('status','needs_review','documentId',intent.id);
  END IF;
  IF intent.target_item IS NOT NULL AND mg_doc_lab.lock_managed_active_item(p_actor,intent.target_item) THEN
    SELECT * INTO i FROM mg_doc_lab.items WHERE id=intent.target_item;
    IF i.journaled AND i.household_id IS NOT DISTINCT FROM intent.household_id
      AND (i.household_id IS NOT NULL OR i.owner_id=p_actor) THEN
      SELECT revision INTO rev FROM mg_doc_lab.warranty_records WHERE id=i.id FOR UPDATE;
      can_link:=FOUND AND rev IS NOT DISTINCT FROM intent.target_revision;
    END IF;
  END IF;
  IF NOT can_link AND NOT intent.allow_independent THEN
    UPDATE mg_doc_lab.upload_intents SET review_required_at=coalesce(review_required_at,clock_timestamp()) WHERE id=intent.id;
    RETURN jsonb_build_object('status','needs_review','documentId',intent.id);
  END IF;
  INSERT INTO mg_doc_lab.documents(id,owner_id,household_id,original_name,byte_size,sha256,media_type)
    VALUES(intent.id,intent.owner_id,intent.household_id,intent.original_name,intent.byte_size,intent.sha256,intent.media_type)
    ON CONFLICT(id) DO NOTHING;
  IF NOT FOUND THEN RETURN NULL; END IF;
  outcome_name:='independent';
  IF can_link THEN
    linked:=mg_doc_lab.save_item_document_link(p_actor,intent.target_item,intent.target_revision,intent.id,true);
    IF linked IS NULL OR (linked->>'revision')::bigint IS DISTINCT FROM intent.target_revision+1 THEN
      RAISE EXCEPTION 'Verified upload link changed within locked transaction';
    END IF;
    outcome_name:='linked';
  END IF;
  UPDATE mg_doc_lab.upload_intents SET published_at=statement_timestamp(),outcome=outcome_name,
    linked_revision=CASE WHEN can_link THEN intent.target_revision+1 ELSE NULL END WHERE id=intent.id;
  RETURN jsonb_build_object('status','published','documentId',intent.id,'outcome',outcome_name,
    'linkedRevision',CASE WHEN can_link THEN intent.target_revision+1 ELSE NULL END);
END $newupload$;
REVOKE EXECUTE ON FUNCTION mg_doc_lab.claim_upload_v2(uuid,uuid,uuid,uuid,text,bigint,text,uuid,bigint,boolean,text),
  mg_doc_lab.finish_upload_v2(uuid,uuid,uuid,bigint,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_doc_lab.claim_upload_v2(uuid,uuid,uuid,uuid,text,bigint,text,uuid,bigint,boolean,text),
  mg_doc_lab.finish_upload_v2(uuid,uuid,uuid,bigint,text) TO service_role;


-- LAB ONLY. OCR is a private, unverified derivative of a published original,
-- not an independent invoice or proof of its provenance. No paid AI is used.
CREATE TABLE mg_doc_lab.document_ocr (
  document_id uuid PRIMARY KEY REFERENCES mg_doc_lab.documents(id) ON DELETE RESTRICT,
  original_sha256 text NOT NULL CHECK(original_sha256 ~ '^[0-9a-f]{64}$'),
  body text NOT NULL CHECK(octet_length(body) BETWEEN 1 AND 24000 AND length(btrim(body))>0),
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
ALTER TABLE mg_doc_lab.document_ocr ENABLE ROW LEVEL SECURITY;
CREATE POLICY ocr_read ON mg_doc_lab.document_ocr FOR SELECT TO authenticated
  USING(EXISTS(SELECT 1 FROM mg_doc_lab.documents d WHERE d.id=document_ocr.document_id
      AND d.sha256=document_ocr.original_sha256 AND d.trashed_at IS NULL));
REVOKE ALL ON mg_doc_lab.document_ocr FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON mg_doc_lab.document_ocr TO authenticated;
GRANT SELECT,INSERT ON mg_doc_lab.document_ocr TO service_role;

CREATE FUNCTION mg_doc_lab.save_document_ocr(p_actor uuid,p_document uuid,p_hash text,p_body text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $ocr$
DECLARE d mg_doc_lab.documents%ROWTYPE; old mg_doc_lab.document_ocr%ROWTYPE;
BEGIN
  IF p_actor IS NULL OR p_document IS NULL OR p_hash IS NULL OR p_body IS NULL
    OR octet_length(p_body) NOT BETWEEN 1 AND 24000 OR length(btrim(p_body))=0
    THEN RETURN NULL; END IF;
  -- The document lock serializes OCR creation and document trash. Current
  -- scope membership is verified again inside the same transaction.
  SELECT * INTO d FROM mg_doc_lab.documents WHERE id=p_document FOR UPDATE;
  IF NOT FOUND OR d.trashed_at IS NOT NULL OR d.sha256 IS DISTINCT FROM p_hash
    OR NOT mg_doc_lab.lock_legacy_copy_scope(p_actor,d.owner_id,d.household_id) THEN RETURN NULL; END IF;
  SELECT * INTO old FROM mg_doc_lab.document_ocr WHERE document_id=p_document;
  IF FOUND THEN
    IF old.original_sha256 IS DISTINCT FROM p_hash OR old.body IS DISTINCT FROM p_body THEN RETURN NULL; END IF;
    RETURN jsonb_build_object('documentId',p_document,'status','stored');
  END IF;
  INSERT INTO mg_doc_lab.document_ocr(document_id,original_sha256,body,actor_id)
    VALUES(p_document,p_hash,p_body,p_actor);
  RETURN jsonb_build_object('documentId',p_document,'status','stored');
END $ocr$;
REVOKE EXECUTE ON FUNCTION mg_doc_lab.save_document_ocr(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_doc_lab.save_document_ocr(uuid,uuid,text,text) TO service_role;


-- LAB ONLY. Explicit second confirmation for an uploaded original held
-- for review. Keep the initial reservation and its fallback decision intact.
CREATE TABLE mg_doc_lab.upload_review_approvals (
  document_id uuid PRIMARY KEY REFERENCES mg_doc_lab.upload_intents(id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL,
  review_required_at timestamptz NOT NULL,
  approved_at timestamptz NOT NULL,
  sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
  decision text NOT NULL CHECK(decision='independent')
);
ALTER TABLE mg_doc_lab.upload_review_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mg_doc_lab.upload_review_approvals FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON mg_doc_lab.upload_review_approvals TO service_role;

-- The trusted endpoint derives p_actor from the actual authenticated JWT.
-- Only the original uploader, still entitled in the exact original scope,
-- may list pending approvals. No token, hash, path or text is returned.
CREATE FUNCTION mg_doc_lab.list_upload_reviews(p_actor uuid,p_household uuid,p_limit integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $review$
DECLARE result jsonb;
BEGIN
  IF p_actor IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
    OR NOT mg_doc_lab.lock_legacy_copy_scope(p_actor,p_actor,p_household) THEN RETURN NULL; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'name',r.original_name,'byteSize',r.byte_size,
    'mediaType',r.media_type,'reviewAt',r.review_required_at,'householdId',r.household_id)
    ORDER BY r.review_required_at,r.id),'[]'::jsonb) INTO result
  FROM (SELECT * FROM mg_doc_lab.upload_intents u WHERE u.protocol='v2'
    AND u.owner_id=p_actor AND u.household_id IS NOT DISTINCT FROM p_household
    AND u.review_required_at IS NOT NULL AND u.published_at IS NULL
    ORDER BY u.review_required_at,u.id LIMIT p_limit+1) r;
  RETURN result;
END $review$;

-- Internal inspection only: the worker needs the immutable fingerprint
-- and type to re-read the stored bytes. Never return this to a browser.
CREATE FUNCTION mg_doc_lab.inspect_upload_review(p_actor uuid,p_id uuid,p_review_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $review$
DECLARE r mg_doc_lab.upload_intents%ROWTYPE;
BEGIN
  IF p_actor IS NULL OR p_id IS NULL OR p_review_at IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO r FROM mg_doc_lab.upload_intents WHERE id=p_id;
  IF NOT FOUND OR r.protocol<>'v2' OR r.owner_id IS DISTINCT FROM p_actor
    OR r.review_required_at IS DISTINCT FROM p_review_at
    OR (r.published_at IS NOT NULL AND r.reviewed_at IS NULL)
    OR NOT mg_doc_lab.lock_legacy_copy_scope(p_actor,r.owner_id,r.household_id) THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('id',r.id,'name',r.original_name,'mediaType',r.media_type,'byteSize',r.byte_size,'sha256',r.sha256);
END $review$;

-- Only the trusted worker calls after checking the actual stored bytes.
-- Publish the same document ID as an independent original and record the
-- explicit second approval in the same transaction. No links are created.
CREATE FUNCTION mg_doc_lab.approve_upload_independent(
  p_actor uuid,p_id uuid,p_review_at timestamptz,p_size bigint,p_hash text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $review$
DECLARE r mg_doc_lab.upload_intents%ROWTYPE; d mg_doc_lab.documents%ROWTYPE;
  a mg_doc_lab.upload_review_approvals%ROWTYPE; approved timestamptz;
BEGIN
  IF p_actor IS NULL OR p_id IS NULL OR p_review_at IS NULL THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('document:'||p_id::text,0));
  SELECT * INTO r FROM mg_doc_lab.upload_intents WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR r.protocol<>'v2' OR r.owner_id IS DISTINCT FROM p_actor
    OR r.review_required_at IS DISTINCT FROM p_review_at OR r.byte_size IS DISTINCT FROM p_size
    OR r.sha256 IS DISTINCT FROM p_hash OR NOT mg_doc_lab.lock_legacy_copy_scope(p_actor,r.owner_id,r.household_id)
    THEN RETURN NULL; END IF;
  IF r.published_at IS NOT NULL THEN
    SELECT * INTO a FROM mg_doc_lab.upload_review_approvals WHERE document_id=p_id;
    IF NOT FOUND OR a.actor_id IS DISTINCT FROM p_actor OR a.review_required_at IS DISTINCT FROM p_review_at
      OR a.sha256 IS DISTINCT FROM p_hash OR r.outcome<>'independent' OR r.reviewed_at IS DISTINCT FROM a.approved_at THEN RETURN NULL; END IF;
    SELECT * INTO d FROM mg_doc_lab.documents WHERE id=p_id;
    IF NOT FOUND OR d.owner_id IS DISTINCT FROM r.owner_id OR d.household_id IS DISTINCT FROM r.household_id
      OR d.sha256<>r.sha256 OR d.byte_size<>r.byte_size OR d.original_name<>r.original_name OR d.media_type<>r.media_type THEN RETURN NULL; END IF;
    RETURN jsonb_build_object('status','published','documentId',r.id,'outcome','independent','reviewAt',r.review_required_at);
  END IF;
  IF r.allow_independent OR r.target_item IS NULL THEN RETURN NULL; END IF;
  INSERT INTO mg_doc_lab.documents(id,owner_id,household_id,original_name,byte_size,sha256,media_type)
    VALUES(r.id,r.owner_id,r.household_id,r.original_name,r.byte_size,r.sha256,r.media_type)
    ON CONFLICT(id) DO NOTHING;
  IF NOT FOUND THEN RETURN NULL; END IF;
  approved:=clock_timestamp();
  INSERT INTO mg_doc_lab.upload_review_approvals(document_id,actor_id,review_required_at,approved_at,sha256,decision)
    VALUES(r.id,p_actor,r.review_required_at,approved,r.sha256,'independent');
  UPDATE mg_doc_lab.upload_intents SET published_at=approved,reviewed_at=approved,outcome='independent',linked_revision=NULL WHERE id=p_id;
  RETURN jsonb_build_object('status','published','documentId',r.id,'outcome','independent','reviewAt',r.review_required_at);
END $review$;
REVOKE EXECUTE ON FUNCTION mg_doc_lab.list_upload_reviews(uuid,uuid,integer),
  mg_doc_lab.inspect_upload_review(uuid,uuid,timestamptz),mg_doc_lab.approve_upload_independent(uuid,uuid,timestamptz,bigint,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_doc_lab.list_upload_reviews(uuid,uuid,integer),
  mg_doc_lab.inspect_upload_review(uuid,uuid,timestamptz),mg_doc_lab.approve_upload_independent(uuid,uuid,timestamptz,bigint,text) TO service_role;


-- LAB ONLY. Document lifecycle revision protects the new library and trash
-- adapters from a confirmation made before a trash/restore cycle.
ALTER TABLE mg_doc_lab.documents ADD COLUMN lifecycle_revision bigint NOT NULL DEFAULT 0
  CHECK(lifecycle_revision BETWEEN 0 AND 9007199254740991);
CREATE FUNCTION mg_doc_lab.advance_document_lifecycle() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $docrevision$
BEGIN
  IF NEW.trashed_at IS DISTINCT FROM OLD.trashed_at THEN
    NEW.lifecycle_revision:=OLD.lifecycle_revision+1;
  ELSE
    NEW.lifecycle_revision:=OLD.lifecycle_revision;
  END IF;
  RETURN NEW;
END $docrevision$;
-- PostgreSQL runs triggers of the same kind in alphabetical order; the
-- existing doc_trash_time normalizes the timestamp before this trigger.
CREATE TRIGGER z_document_revision BEFORE UPDATE ON mg_doc_lab.documents
  FOR EACH ROW EXECUTE FUNCTION mg_doc_lab.advance_document_lifecycle();
REVOKE EXECUTE ON FUNCTION mg_doc_lab.advance_document_lifecycle() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_doc_lab.advance_document_lifecycle() TO service_role;
CREATE OR REPLACE VIEW mg_doc_lab.library WITH (security_invoker = true) AS
  SELECT * FROM mg_doc_lab.documents WHERE trashed_at IS NULL;
CREATE OR REPLACE VIEW mg_doc_lab.document_trash WITH (security_invoker = true) AS
  SELECT * FROM mg_doc_lab.documents WHERE trashed_at IS NOT NULL;
CREATE VIEW mg_doc_lab.workspace_library WITH (security_invoker = true) AS
  SELECT d.id,d.original_name,d.household_id,d.byte_size,d.media_type,d.lifecycle_revision,
    mg_doc_lab.can_manage_scope(d.owner_id,d.household_id) AS can_trash,
    (SELECT count(*) FROM mg_doc_lab.links l WHERE l.document_id=d.id) AS visible_links
  FROM mg_doc_lab.documents d WHERE d.trashed_at IS NULL;
REVOKE ALL ON mg_doc_lab.workspace_library FROM PUBLIC,anon,authenticated;
GRANT SELECT ON mg_doc_lab.workspace_library TO authenticated;
-- Scope check is inside the same locked transaction for a tracked item.
CREATE FUNCTION mg_doc_lab.restore_scoped_tracked_item(
  p_actor uuid,p_item uuid,p_revision bigint,p_expected_trash timestamptz,p_household uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $scopedrestore$
DECLARE i mg_doc_lab.items%ROWTYPE;
BEGIN
  SELECT * INTO i FROM mg_doc_lab.items WHERE id=p_item FOR UPDATE;
  IF NOT FOUND OR i.household_id IS DISTINCT FROM p_household THEN RETURN NULL; END IF;
  RETURN mg_doc_lab.save_tracked_item_trash(p_actor,p_item,p_revision,false,p_expected_trash);
END $scopedrestore$;
REVOKE EXECUTE ON FUNCTION mg_doc_lab.restore_scoped_tracked_item(uuid,uuid,bigint,timestamptz,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_doc_lab.restore_scoped_tracked_item(uuid,uuid,bigint,timestamptz,uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
