-- DISPOSABLE LOCAL SCHEMA BRIDGE ONLY. Not a Drizzle migration.
-- Requires the real checked-in application migrations 0000..0031 to have run.
DO $$ BEGIN
  IF current_setting('mg_document_bridge.disposable',true) IS DISTINCT FROM 'yes'
     OR to_regnamespace('mg_document_bridge') IS NOT NULL
  THEN RAISE EXCEPTION 'Fresh disposable application-schema bridge required'; END IF;
  IF to_regclass('public.items') IS NULL
     OR to_regclass('public.household_members') IS NULL
     OR to_regclass('public.store_checkout_reservations') IS NULL
     OR to_regprocedure('public.can_access_item(uuid,uuid)') IS NULL
  THEN RAISE EXCEPTION 'Expected application tables/functions missing'; END IF;
  -- PostgreSQL deparses CASE expressions with formatting/parentheses that
  -- vary. Check the named policy's required components, not its whitespace.
  -- This is only a structural precondition. Existing pgTAP tests and actual
  -- JWT tests below prove the membership-revocation behavior separately.
  IF NOT EXISTS(
       SELECT 1 FROM pg_catalog.pg_policies
       WHERE schemaname='public' AND tablename='items' AND policyname='read own or household'
         AND cmd='SELECT' AND 'authenticated'=ANY(roles)
         AND qual ILIKE '%CASE%' AND qual ILIKE '%household_id%'
         AND qual ILIKE '%IS NULL%' AND qual ILIKE '%user_id%'
         AND qual ILIKE '%is_household_member%'
     )
  THEN RAISE EXCEPTION 'Expected household item policy 0031 missing'; END IF;
END $$;
CREATE SCHEMA mg_document_bridge;
REVOKE ALL ON SCHEMA mg_document_bridge FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA mg_document_bridge TO authenticated,service_role;

-- Unlike the earlier lab, the application's existing household_members
-- table has no owner/admin/member/reader role column. This candidate uses
-- a deliberately conservative mapping, not a new commercial/role policy:
-- current members read; owner/uploader or current household creator manage.
CREATE FUNCTION mg_document_bridge.can_read_scope(p_owner uuid,p_household uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT auth.uid() IS NOT NULL AND CASE WHEN p_household IS NULL THEN p_owner=auth.uid()
 ELSE EXISTS(SELECT 1 FROM public.household_members m WHERE m.household_id=p_household AND m.user_id=auth.uid()) END
$$;
CREATE FUNCTION mg_document_bridge.can_manage_scope(p_owner uuid,p_household uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT mg_document_bridge.can_read_scope(p_owner,p_household)
 AND (p_owner=auth.uid() OR (p_household IS NOT NULL AND EXISTS(
 SELECT 1 FROM public.households h WHERE h.id=p_household AND h.created_by=auth.uid())))
$$;
REVOKE ALL ON FUNCTION mg_document_bridge.can_read_scope(uuid,uuid),mg_document_bridge.can_manage_scope(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_document_bridge.can_read_scope(uuid,uuid),mg_document_bridge.can_manage_scope(uuid,uuid) TO authenticated,service_role;

-- No duplicated synthetic items, households or memberships. Use the actual
-- public.items row and a generated scope key. Composite foreign keys make
-- an old client's deletion/scope change of a linked object fail closed.
-- This is intentionally a candidate compatibility fence: old joins/account
-- deletion must be redesigned before a real activation.
ALTER TABLE public.items ADD COLUMN bridge_scope_key text GENERATED ALWAYS AS
  (CASE WHEN household_id IS NULL THEN 'p:'||user_id::text ELSE 'h:'||household_id::text END) STORED;
ALTER TABLE public.items ADD CONSTRAINT bridge_item_scope_unique UNIQUE(id,bridge_scope_key);

CREATE TABLE mg_document_bridge.documents(
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  household_id uuid REFERENCES public.households(id) ON DELETE RESTRICT,
  original_name text NOT NULL CHECK(length(btrim(original_name)) BETWEEN 1 AND 255
    AND original_name !~ '[[:cntrl:]]' AND position('/' IN original_name)=0 AND position(chr(92) IN original_name)=0),
  byte_size bigint NOT NULL CHECK(byte_size BETWEEN 1 AND 8388608),
  sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
  media_type text NOT NULL CHECK(media_type IN ('application/pdf','image/jpeg','image/png','image/webp','image/heic','image/heif')),
  storage_key text GENERATED ALWAYS AS ('documents/'||id::text) STORED UNIQUE,
  scope_key text GENERATED ALWAYS AS (CASE WHEN household_id IS NULL THEN 'p:'||owner_id::text ELSE 'h:'||household_id::text END) STORED,
  lifecycle_revision bigint NOT NULL DEFAULT 0 CHECK(lifecycle_revision BETWEEN 0 AND 9007199254740991),
  trashed_at timestamptz,
  UNIQUE(id,scope_key)
);
CREATE TABLE mg_document_bridge.links(
  document_id uuid NOT NULL,
  item_id uuid NOT NULL,
  scope_key text NOT NULL,
  PRIMARY KEY(document_id,item_id),
  FOREIGN KEY(document_id,scope_key) REFERENCES mg_document_bridge.documents(id,scope_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(item_id,scope_key) REFERENCES public.items(id,bridge_scope_key) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX bridge_links_item ON mg_document_bridge.links(item_id);
CREATE INDEX bridge_documents_household ON mg_document_bridge.documents(household_id,id);
CREATE INDEX bridge_documents_owner ON mg_document_bridge.documents(owner_id,id) WHERE household_id IS NULL;
CREATE TABLE mg_document_bridge.document_history(
  document_id uuid NOT NULL REFERENCES mg_document_bridge.documents(id) ON DELETE RESTRICT,
  revision bigint NOT NULL CHECK(revision>0),
  actor_id uuid NOT NULL,
  action text NOT NULL CHECK(action IN ('trashed','restored')),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(document_id,revision)
);
ALTER TABLE mg_document_bridge.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE mg_document_bridge.links ENABLE ROW LEVEL SECURITY;
ALTER TABLE mg_document_bridge.document_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mg_document_bridge FROM PUBLIC,anon,authenticated,service_role;
CREATE POLICY bridge_document_read ON mg_document_bridge.documents FOR SELECT TO authenticated
 USING(mg_document_bridge.can_read_scope(owner_id,household_id)
   AND (trashed_at IS NULL OR mg_document_bridge.can_manage_scope(owner_id,household_id)));
CREATE POLICY bridge_link_read ON mg_document_bridge.links FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM mg_document_bridge.documents d JOIN public.items i ON i.id=links.item_id
   WHERE d.id=links.document_id AND d.scope_key=links.scope_key AND i.bridge_scope_key=links.scope_key AND d.trashed_at IS NULL));
CREATE POLICY bridge_history_read ON mg_document_bridge.document_history FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM mg_document_bridge.documents d WHERE d.id=document_history.document_id));
GRANT SELECT ON mg_document_bridge.documents,mg_document_bridge.links,mg_document_bridge.document_history TO authenticated;
GRANT SELECT,INSERT ON mg_document_bridge.documents,mg_document_bridge.links,mg_document_bridge.document_history TO service_role;
GRANT UPDATE(trashed_at,lifecycle_revision) ON mg_document_bridge.documents TO service_role;

CREATE VIEW mg_document_bridge.library WITH(security_invoker=true) AS
 SELECT d.id,d.original_name,d.household_id,d.byte_size,d.media_type,d.lifecycle_revision,
   mg_document_bridge.can_manage_scope(d.owner_id,d.household_id) AS can_trash,
   (SELECT count(*) FROM mg_document_bridge.links l WHERE l.document_id=d.id) AS visible_links
 FROM mg_document_bridge.documents d WHERE d.trashed_at IS NULL;
CREATE VIEW mg_document_bridge.trash WITH(security_invoker=true) AS
 SELECT id,original_name,household_id,lifecycle_revision,trashed_at
 FROM mg_document_bridge.documents WHERE trashed_at IS NOT NULL;
REVOKE ALL ON mg_document_bridge.library,mg_document_bridge.trash FROM PUBLIC,anon,authenticated;
GRANT SELECT ON mg_document_bridge.library,mg_document_bridge.trash TO authenticated;
CREATE POLICY bridge_original_read ON storage.objects FOR SELECT TO authenticated
 USING(bucket_id='mg-bridge-originals' AND EXISTS(
   SELECT 1 FROM mg_document_bridge.documents d WHERE d.storage_key=storage.objects.name AND d.trashed_at IS NULL));
-- No direct user Storage writes. Existing receipt and photo policies are
-- left intact in this copy; do not mistake this for an old-client freeze.

-- A service endpoint must derive p_actor from verified Auth, not a client
-- body. Lock actual membership and household creator to serialize revocation.
CREATE FUNCTION mg_document_bridge.lock_manage_scope(p_actor uuid,p_owner uuid,p_household uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE creator uuid;
BEGIN
  IF p_actor IS NULL OR p_owner IS NULL OR mg_document_bridge.erasure_held(p_actor) OR mg_document_bridge.erasure_held(p_owner) THEN RETURN false; END IF;
  IF p_household IS NULL THEN RETURN p_actor=p_owner; END IF;
  SELECT created_by INTO creator FROM public.households WHERE id=p_household FOR SHARE;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM 1 FROM public.household_members WHERE household_id=p_household AND user_id=p_actor FOR SHARE;
  RETURN FOUND AND (p_actor=p_owner OR p_actor=creator);
END $$;

CREATE FUNCTION mg_document_bridge.link_existing_item(p_actor uuid,p_document uuid,p_item uuid,p_household uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE i public.items%ROWTYPE; d mg_document_bridge.documents%ROWTYPE;
BEGIN
  IF p_actor IS NULL OR p_document IS NULL OR p_item IS NULL THEN RETURN false; END IF;
  SELECT * INTO i FROM public.items WHERE id=p_item FOR UPDATE;
  IF NOT FOUND OR i.household_id IS DISTINCT FROM p_household OR i.bridge_trashed_at IS NOT NULL THEN RETURN false; END IF;
  SELECT * INTO d FROM mg_document_bridge.documents WHERE id=p_document FOR SHARE;
  IF NOT FOUND OR d.trashed_at IS NOT NULL OR d.household_id IS DISTINCT FROM p_household
    OR i.bridge_scope_key<>d.scope_key
    OR NOT mg_document_bridge.lock_manage_scope(p_actor,i.user_id,i.household_id)
    OR NOT mg_document_bridge.lock_manage_scope(p_actor,d.owner_id,d.household_id) THEN RETURN false; END IF;
  INSERT INTO mg_document_bridge.links(document_id,item_id,scope_key)
    VALUES(d.id,i.id,d.scope_key) ON CONFLICT DO NOTHING;
  RETURN FOUND OR EXISTS(SELECT 1 FROM mg_document_bridge.links l WHERE l.document_id=d.id AND l.item_id=i.id AND l.scope_key=d.scope_key);
END $$;

CREATE FUNCTION mg_document_bridge.change_document_state(
  p_actor uuid,p_document uuid,p_household uuid,p_revision bigint,p_expected_trash timestamptz,p_trash boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE d mg_document_bridge.documents%ROWTYPE; changed mg_document_bridge.documents%ROWTYPE;
BEGIN
  IF p_actor IS NULL OR p_document IS NULL OR p_revision IS NULL OR p_revision<0
    OR p_revision>=9007199254740991 OR p_trash IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO d FROM mg_document_bridge.documents WHERE id=p_document FOR UPDATE;
  IF NOT FOUND OR d.household_id IS DISTINCT FROM p_household OR d.lifecycle_revision<>p_revision
    OR d.trashed_at IS DISTINCT FROM p_expected_trash
    OR (p_trash AND d.trashed_at IS NOT NULL) OR (NOT p_trash AND d.trashed_at IS NULL)
    OR NOT mg_document_bridge.lock_manage_scope(p_actor,d.owner_id,d.household_id) THEN RETURN NULL; END IF;
  UPDATE mg_document_bridge.documents SET lifecycle_revision=d.lifecycle_revision+1,
    trashed_at=CASE WHEN p_trash THEN clock_timestamp() ELSE NULL END WHERE id=d.id RETURNING * INTO changed;
  INSERT INTO mg_document_bridge.document_history(document_id,revision,actor_id,action)
    VALUES(d.id,changed.lifecycle_revision,p_actor,CASE WHEN p_trash THEN 'trashed' ELSE 'restored' END);
  RETURN jsonb_build_object('status',CASE WHEN p_trash THEN 'trashed' ELSE 'restored' END,
    'id',d.id,'revision',changed.lifecycle_revision,'trashedAt',changed.trashed_at);
END $$;
REVOKE ALL ON FUNCTION mg_document_bridge.lock_manage_scope(uuid,uuid,uuid),
 mg_document_bridge.link_existing_item(uuid,uuid,uuid,uuid),
 mg_document_bridge.change_document_state(uuid,uuid,uuid,bigint,timestamptz,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_document_bridge.lock_manage_scope(uuid,uuid,uuid),
 mg_document_bridge.link_existing_item(uuid,uuid,uuid,uuid),
 mg_document_bridge.change_document_state(uuid,uuid,uuid,bigint,timestamptz,boolean) TO service_role;

-- LAB ONLY. Read-only blocker inventory for the old account deletion flow.
-- The supplied identity is trusted server context. This is deliberately not
-- a permission to delete: a zero count cannot prove a later operation safe.
-- Do not modify the existing account-deletion functions or run an erasure.
CREATE FUNCTION mg_document_bridge.inspect_legacy_erasure_blockers(p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE linked bigint; personal bigint; retained bigint; sole bigint; created bigint;
BEGIN
  IF p_actor IS NULL THEN RETURN NULL; END IF;
  -- Match the real legacy planner's current scope: personal items or
  -- items in a household where this user is the sole current member.
  SELECT count(DISTINCT i.id) INTO linked
  FROM public.items i JOIN mg_document_bridge.links l ON l.item_id=i.id
  WHERE i.user_id=p_actor AND (i.household_id IS NULL OR (
    EXISTS(SELECT 1 FROM public.household_members m WHERE m.household_id=i.household_id AND m.user_id=p_actor)
    AND NOT EXISTS(SELECT 1 FROM public.household_members m WHERE m.household_id=i.household_id AND m.user_id<>p_actor)));
  SELECT count(*) INTO personal FROM mg_document_bridge.documents d
    WHERE d.owner_id=p_actor AND d.household_id IS NULL;
  -- Shared documents can retain attribution/identity even when their owner
  -- has already left the household. Account deletion needs an explicit rule.
  SELECT count(*) INTO retained FROM mg_document_bridge.documents d
    WHERE d.owner_id=p_actor AND d.household_id IS NOT NULL;
  SELECT count(DISTINCT d.household_id) INTO sole FROM mg_document_bridge.documents d
    WHERE d.household_id IS NOT NULL
      AND EXISTS(SELECT 1 FROM public.household_members m WHERE m.household_id=d.household_id AND m.user_id=p_actor)
      AND NOT EXISTS(SELECT 1 FROM public.household_members m WHERE m.household_id=d.household_id AND m.user_id<>p_actor);
  SELECT count(DISTINCT h.id) INTO created FROM public.households h
    WHERE h.created_by=p_actor AND EXISTS(SELECT 1 FROM mg_document_bridge.documents d WHERE d.household_id=h.id);
  RETURN jsonb_build_object('linkedLegacyItems',linked,'personalOriginals',personal,
    'sharedOriginalsWithAttribution',retained,'soleHouseholdsWithOriginals',sole,
    'createdHouseholdsWithOriginals',created,
    'hasKnownBlockers',(linked+personal+retained+sole+created)>0);
END $$;
REVOKE ALL ON FUNCTION mg_document_bridge.inspect_legacy_erasure_blockers(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_document_bridge.inspect_legacy_erasure_blockers(uuid) TO service_role;


-- LAB ONLY. Reuse the actual public.items row, not a second warranty
-- record. A server-owned revision detects all legacy UPDATEs. Only
-- explicitly managed synthetic rows reject writes by older clients.
ALTER TABLE public.items ADD COLUMN bridge_edit_revision bigint NOT NULL DEFAULT 0
  CHECK(bridge_edit_revision BETWEEN 0 AND 9007199254740991),
  ADD COLUMN bridge_managed_edits boolean NOT NULL DEFAULT false,
  ADD COLUMN bridge_trashed_at timestamptz,
  ADD COLUMN bridge_possession text NOT NULL DEFAULT 'unspecified' CHECK(bridge_possession IN ('unspecified','in_possession','sold','donated','discarded','returned')),
  ADD COLUMN bridge_possession_date date,
  ADD CONSTRAINT bridge_possession_date_valid CHECK(bridge_possession_date IS NULL OR (bridge_possession<>'unspecified' AND bridge_possession_date BETWEEN date '1000-01-01' AND date '9999-12-31')),
  ADD CONSTRAINT bridge_managed_lifecycle CHECK(bridge_managed_edits OR (bridge_trashed_at IS NULL AND bridge_possession='unspecified' AND bridge_possession_date IS NULL));

CREATE FUNCTION mg_document_bridge.guard_item_edit_revision()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $rev$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.bridge_managed_edits OR NEW.bridge_edit_revision<>0 OR NEW.bridge_trashed_at IS NOT NULL
      OR NEW.bridge_possession<>'unspecified' OR NEW.bridge_possession_date IS NOT NULL THEN
      RAISE EXCEPTION 'item_edit_revision_server_owned' USING ERRCODE='42501';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.bridge_managed_edits AND (current_user<>'service_role' OR NOT NEW.bridge_managed_edits) THEN
    RAISE EXCEPTION 'managed_item_requires_verified_edit' USING ERRCODE='42501';
  END IF;
  IF NEW.bridge_managed_edits IS DISTINCT FROM OLD.bridge_managed_edits AND current_user<>'service_role' THEN
    RAISE EXCEPTION 'item_edit_management_server_owned' USING ERRCODE='42501';
  END IF;
  IF NEW.bridge_edit_revision IS DISTINCT FROM OLD.bridge_edit_revision THEN
    RAISE EXCEPTION 'item_edit_revision_server_owned' USING ERRCODE='42501';
  END IF;
  IF (NEW.bridge_trashed_at IS DISTINCT FROM OLD.bridge_trashed_at OR NEW.bridge_possession IS DISTINCT FROM OLD.bridge_possession
    OR NEW.bridge_possession_date IS DISTINCT FROM OLD.bridge_possession_date) AND current_user<>'service_role' THEN
    RAISE EXCEPTION 'item_lifecycle_server_owned' USING ERRCODE='42501';
  END IF;
  NEW.bridge_edit_revision:=OLD.bridge_edit_revision+1;
  RETURN NEW;
END $rev$;
CREATE TRIGGER z_bridge_guard_item_edit_revision BEFORE INSERT OR UPDATE ON public.items
  FOR EACH ROW EXECUTE FUNCTION mg_document_bridge.guard_item_edit_revision();
REVOKE EXECUTE ON FUNCTION mg_document_bridge.guard_item_edit_revision() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_document_bridge.guard_item_edit_revision() TO service_role;

CREATE TABLE mg_document_bridge.item_edit_history(
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  revision bigint NOT NULL CHECK(revision>0),
  actor_id uuid NOT NULL,
  action text NOT NULL CHECK(action IN ('commercial_terms','warranty_metadata','repair_added','repair_edited','repair_removed','item_trashed','item_restored','possession_changed')),
  changed_keys text[] NOT NULL CHECK(cardinality(changed_keys) BETWEEN 1 AND 10),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(item_id,revision)
);
ALTER TABLE mg_document_bridge.item_edit_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mg_document_bridge.item_edit_history FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON mg_document_bridge.item_edit_history TO authenticated;
GRANT SELECT,INSERT ON mg_document_bridge.item_edit_history TO service_role;
CREATE POLICY bridge_item_edit_history_read ON mg_document_bridge.item_edit_history FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM public.items i WHERE i.id=item_edit_history.item_id
   AND mg_document_bridge.can_read_scope(i.user_id,i.household_id)));

-- A privileged caller derives p_actor from Auth. The submitted item owner
-- and household are only expectations, never evidence of authority.
-- The exact item, scope, revision and current membership are locked together.
CREATE FUNCTION mg_document_bridge.lock_edit_item(
  p_actor uuid,p_item uuid,p_owner uuid,p_household uuid,p_revision bigint
) RETURNS public.items LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $edit$
DECLARE i public.items%ROWTYPE;
BEGIN
  IF p_actor IS NULL OR p_item IS NULL OR p_owner IS NULL OR p_revision IS NULL
    OR p_revision<0 OR p_revision>=9007199254740991 THEN RETURN NULL; END IF;
  SELECT * INTO i FROM public.items WHERE id=p_item FOR UPDATE;
  IF NOT FOUND OR NOT i.bridge_managed_edits OR i.bridge_trashed_at IS NOT NULL OR i.user_id IS DISTINCT FROM p_owner
    OR i.household_id IS DISTINCT FROM p_household OR i.bridge_edit_revision<>p_revision
    OR NOT mg_document_bridge.lock_manage_scope(p_actor,i.user_id,i.household_id)
    THEN RETURN NULL; END IF;
  RETURN i;
END $edit$;

CREATE FUNCTION mg_document_bridge.valid_civil_date(p_text text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
  RETURN p_text IS NOT NULL AND p_text ~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
    AND to_char(p_text::date,'YYYY-MM-DD')=p_text;
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN RETURN false;
END $fn$;

CREATE FUNCTION mg_document_bridge.valid_commercial_term(p_term jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE mode text; start_date date; months integer;
BEGIN
  IF jsonb_typeof(p_term) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  IF jsonb_typeof(p_term->'mode') IS DISTINCT FROM 'string' THEN RETURN false; END IF;
  mode := p_term->>'mode';
  IF mode='unknown' THEN
    RETURN p_term-ARRAY['mode','startDate']::text[]='{}'::jsonb AND
      (NOT (p_term?'startDate') OR (jsonb_typeof(p_term->'startDate')='string' AND mg_document_bridge.valid_civil_date(p_term->>'startDate')));
  END IF;
  IF jsonb_typeof(p_term->'startDate') IS DISTINCT FROM 'string' OR NOT mg_document_bridge.valid_civil_date(p_term->>'startDate') THEN RETURN false; END IF;
  start_date := (p_term->>'startDate')::date;
  IF mode='lifetime' THEN RETURN p_term-ARRAY['mode','startDate']::text[]='{}'::jsonb; END IF;
  IF mode='date' THEN
    RETURN p_term-ARRAY['mode','startDate','endDate']::text[]='{}'::jsonb AND
      jsonb_typeof(p_term->'endDate')='string' AND mg_document_bridge.valid_civil_date(p_term->>'endDate')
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


-- Change declared commercial terms without replacing contract details or
-- legal warranty columns. Journal only changed categories, not values.
CREATE FUNCTION mg_document_bridge.save_actual_commercial_terms(
  p_actor uuid,p_item uuid,p_owner uuid,p_household uuid,p_revision bigint,p_changes jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $edit$
DECLARE i public.items%ROWTYPE; saved public.items%ROWTYPE; terms jsonb; e record; changed text[]:='{}';
BEGIN
  IF jsonb_typeof(p_changes) IS DISTINCT FROM 'object' OR p_changes='{}'::jsonb
    OR octet_length(p_changes::text)>16000 THEN RETURN NULL; END IF;
  i:=mg_document_bridge.lock_edit_item(p_actor,p_item,p_owner,p_household,p_revision);
  IF i.id IS NULL OR jsonb_typeof(i.warranty_details) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
  terms:=coalesce(i.warranty_details->'commercial_terms_v1','{}'::jsonb);
  IF jsonb_typeof(terms) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
  FOR e IN SELECT key,value FROM jsonb_each(p_changes) ORDER BY key LOOP
    IF e.key NOT IN ('store','brand','constructor','extension','repair')
       OR mg_document_bridge.valid_commercial_term(e.value) IS DISTINCT FROM true THEN RETURN NULL; END IF;
    IF terms->e.key IS DISTINCT FROM e.value OR to_jsonb(i)->(e.key||'_warranty_years') IS DISTINCT FROM 'null'::jsonb THEN
      changed:=array_append(changed,e.key);
    END IF;
  END LOOP;
  IF cardinality(changed)=0 THEN RETURN NULL; END IF;
  UPDATE public.items SET warranty_details=jsonb_set(i.warranty_details,ARRAY['commercial_terms_v1'],terms||p_changes,true),
    store_warranty_years=CASE WHEN p_changes?'store' THEN NULL ELSE i.store_warranty_years END,
    brand_warranty_years=CASE WHEN p_changes?'brand' THEN NULL ELSE i.brand_warranty_years END,
    constructor_warranty_years=CASE WHEN p_changes?'constructor' THEN NULL ELSE i.constructor_warranty_years END,
    extension_warranty_years=CASE WHEN p_changes?'extension' THEN NULL ELSE i.extension_warranty_years END,
    repair_warranty_years=CASE WHEN p_changes?'repair' THEN NULL ELSE i.repair_warranty_years END
    WHERE id=i.id AND bridge_edit_revision=p_revision RETURNING * INTO saved;
  IF NOT FOUND OR saved.bridge_edit_revision<>p_revision+1 THEN RAISE EXCEPTION 'Revision not confirmed'; END IF;
  INSERT INTO mg_document_bridge.item_edit_history(item_id,revision,actor_id,action,changed_keys)
    VALUES(i.id,saved.bridge_edit_revision,p_actor,'commercial_terms',changed);
  RETURN jsonb_build_object('id',i.id,'revision',saved.bridge_edit_revision,'status','saved');
END $edit$;

-- Existing warranty/insurance text is patched within one section. The
-- old contract_file and unknown fields are never replaced by this RPC.
-- File attachment and storage transitions remain a distinct operation.
CREATE FUNCTION mg_document_bridge.save_actual_warranty_metadata(
  p_actor uuid,p_item uuid,p_owner uuid,p_household uuid,p_revision bigint,p_section text,p_changes jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $edit$
DECLARE i public.items%ROWTYPE; saved public.items%ROWTYPE; previous jsonb; next jsonb; e record;
  allowed text[]; changed text[]:='{}'; terms jsonb;
BEGIN
  IF p_section IS NULL OR p_section NOT IN ('store','brand','constructor','extension','repair','damage_theft_insurance')
    OR jsonb_typeof(p_changes) IS DISTINCT FROM 'object' OR p_changes='{}'::jsonb
    OR octet_length(p_changes::text)>32000 THEN RETURN NULL; END IF;
  i:=mg_document_bridge.lock_edit_item(p_actor,p_item,p_owner,p_household,p_revision);
  IF i.id IS NULL OR jsonb_typeof(i.warranty_details) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
  previous:=coalesce(i.warranty_details->p_section,'{}'::jsonb);
  IF jsonb_typeof(previous) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
  terms:=coalesce(i.warranty_details->'commercial_terms_v1','{}'::jsonb);
  IF jsonb_typeof(terms) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
  allowed:=CASE WHEN p_section='damage_theft_insurance' THEN ARRAY['contract_number','start_date','end_date']
                ELSE ARRAY['provider','start_date','conditions'] END;
  FOR e IN SELECT key,value FROM jsonb_each(p_changes) ORDER BY key LOOP
    IF NOT (e.key=ANY(allowed)) OR jsonb_typeof(e.value) IS DISTINCT FROM 'string'
      OR length(e.value#>>'{}')>(CASE WHEN e.key='conditions' THEN 8000 ELSE 255 END) THEN RETURN NULL; END IF;
    IF e.key IN ('start_date','end_date') AND e.value#>>'{}'<>'' AND
      mg_document_bridge.valid_civil_date(e.value#>>'{}') IS DISTINCT FROM true THEN RETURN NULL; END IF;
    IF e.key='start_date' AND p_section<>'damage_theft_insurance' AND terms?p_section THEN RETURN NULL; END IF;
    IF previous->e.key IS DISTINCT FROM e.value THEN changed:=array_append(changed,e.key); END IF;
  END LOOP;
  next:=previous||p_changes;
  IF p_section='damage_theft_insurance' THEN
    IF (coalesce(next->>'start_date','')<>'' AND mg_document_bridge.valid_civil_date(next->>'start_date') IS DISTINCT FROM true)
      OR (coalesce(next->>'end_date','')<>'' AND mg_document_bridge.valid_civil_date(next->>'end_date') IS DISTINCT FROM true)
      OR (coalesce(next->>'start_date','')<>'' AND coalesce(next->>'end_date','')<>'' AND next->>'end_date'<next->>'start_date')
      THEN RETURN NULL; END IF;
  END IF;
  IF cardinality(changed)=0 THEN RETURN NULL; END IF;
  UPDATE public.items SET warranty_details=jsonb_set(i.warranty_details,ARRAY[p_section],next,true)
    WHERE id=i.id AND bridge_edit_revision=p_revision RETURNING * INTO saved;
  IF NOT FOUND OR saved.bridge_edit_revision<>p_revision+1 THEN RAISE EXCEPTION 'Revision not confirmed'; END IF;
  INSERT INTO mg_document_bridge.item_edit_history(item_id,revision,actor_id,action,changed_keys)
    VALUES(i.id,saved.bridge_edit_revision,p_actor,'warranty_metadata',ARRAY[p_section]);
  RETURN jsonb_build_object('id',i.id,'revision',saved.bridge_edit_revision,'status','saved');
END $edit$;

-- Keep the currently supported repair fields and preserve every other
-- original property and unrelated raw entry. The full known-field draft
-- must be submitted for add/edit; omitted optional known fields are cleared.
CREATE FUNCTION mg_document_bridge.valid_actual_repair(p_repair jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $edit$
DECLARE k text; v text; previous date; parsed date;
BEGIN
  IF jsonb_typeof(p_repair) IS DISTINCT FROM 'object' OR octet_length(p_repair::text)>32000
    OR p_repair-ARRAY['id','type','failureDate','problem','requestDate','dropDate','returnDate','repairer','amount','partsWarrantyMonths']::text[]<>'{}'::jsonb
    OR jsonb_typeof(p_repair->'id') IS DISTINCT FROM 'string'
    OR length(p_repair->>'id') NOT BETWEEN 1 AND 128
    OR jsonb_typeof(p_repair->'type') IS DISTINCT FROM 'string'
    OR p_repair->>'type' NOT IN ('legal','commercial','paid','replacement','other')
    THEN RETURN false; END IF;
  FOREACH k IN ARRAY ARRAY['failureDate','requestDate','dropDate','returnDate'] LOOP
    IF p_repair?k THEN
      IF jsonb_typeof(p_repair->k) IS DISTINCT FROM 'string' OR mg_document_bridge.valid_civil_date(p_repair->>k) IS DISTINCT FROM true
      THEN RETURN false; END IF;
      parsed:=(p_repair->>k)::date;
      IF previous IS NOT NULL AND parsed<previous THEN RETURN false; END IF;
      previous:=parsed;
    END IF;
  END LOOP;
  FOREACH k IN ARRAY ARRAY['problem','repairer'] LOOP
    IF p_repair?k AND (jsonb_typeof(p_repair->k) IS DISTINCT FROM 'string' OR length(p_repair->>k)>8000) THEN RETURN false; END IF;
  END LOOP;
  IF p_repair?'amount' THEN
    IF jsonb_typeof(p_repair->'amount') IS DISTINCT FROM 'number'
      OR (p_repair->>'amount') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' THEN RETURN false; END IF;
  END IF;
  IF p_repair?'partsWarrantyMonths' THEN
    IF jsonb_typeof(p_repair->'partsWarrantyMonths') IS DISTINCT FROM 'number'
      OR (p_repair->>'partsWarrantyMonths') !~ '^[1-9][0-9]{0,3}$' THEN RETURN false; END IF;
    IF (p_repair->>'partsWarrantyMonths')::integer>1200 THEN RETURN false; END IF;
  END IF;
  RETURN true;
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range THEN RETURN false;
END $edit$;

CREATE FUNCTION mg_document_bridge.save_actual_repair(
  p_actor uuid,p_item uuid,p_owner uuid,p_household uuid,p_revision bigint,p_action text,p_repair_id text,p_repair jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $edit$
DECLARE i public.items%ROWTYPE; saved public.items%ROWTYPE; n integer; previous jsonb; replacement jsonb; next jsonb;
  known text[]:=ARRAY['id','type','failureDate','problem','requestDate','dropDate','returnDate','repairer','amount','partsWarrantyMonths'];
  action_name text;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('add','edit','remove') OR p_repair_id IS NULL
    OR length(p_repair_id) NOT BETWEEN 1 AND 128 THEN RETURN NULL; END IF;
  IF p_action='remove' THEN
    IF p_repair IS NOT NULL THEN RETURN NULL; END IF;
  ELSE
    IF mg_document_bridge.valid_actual_repair(p_repair) IS DISTINCT FROM true OR p_repair->>'id' IS DISTINCT FROM p_repair_id THEN RETURN NULL; END IF;
  END IF;
  i:=mg_document_bridge.lock_edit_item(p_actor,p_item,p_owner,p_household,p_revision);
  IF i.id IS NULL OR jsonb_typeof(i.repairs) IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
  SELECT count(*) INTO n FROM jsonb_array_elements(i.repairs) r WHERE r->>'id'=p_repair_id;
  IF p_action='add' THEN
    IF n<>0 OR jsonb_array_length(i.repairs)>=500 THEN RETURN NULL; END IF;
    next:=i.repairs||jsonb_build_array(p_repair);action_name:='repair_added';
  ELSE
    IF n<>1 THEN RETURN NULL; END IF;
    SELECT r INTO previous FROM jsonb_array_elements(i.repairs) r WHERE r->>'id'=p_repair_id;
    IF jsonb_typeof(previous) IS DISTINCT FROM 'object' OR jsonb_typeof(previous->'id') IS DISTINCT FROM 'string'
      OR jsonb_typeof(previous->'type') IS DISTINCT FROM 'string'
      OR previous->>'type' NOT IN ('legal','commercial','paid','replacement','other') THEN RETURN NULL; END IF;
    IF p_action='remove' THEN
      SELECT coalesce(jsonb_agg(r.value ORDER BY r.ordinality),'[]'::jsonb) INTO next
        FROM jsonb_array_elements(i.repairs) WITH ORDINALITY r(value,ordinality) WHERE r.value->>'id' IS DISTINCT FROM p_repair_id;
      action_name:='repair_removed';
    ELSE
      replacement:=(previous-known)||p_repair;
      IF replacement=previous THEN RETURN NULL; END IF;
      SELECT coalesce(jsonb_agg(CASE WHEN r.value->>'id'=p_repair_id THEN replacement ELSE r.value END ORDER BY r.ordinality),'[]'::jsonb) INTO next
        FROM jsonb_array_elements(i.repairs) WITH ORDINALITY r(value,ordinality);
      action_name:='repair_edited';
    END IF;
  END IF;
  UPDATE public.items SET repairs=next WHERE id=i.id AND bridge_edit_revision=p_revision RETURNING * INTO saved;
  IF NOT FOUND OR saved.bridge_edit_revision<>p_revision+1 THEN RAISE EXCEPTION 'Revision not confirmed'; END IF;
  INSERT INTO mg_document_bridge.item_edit_history(item_id,revision,actor_id,action,changed_keys)
    VALUES(i.id,saved.bridge_edit_revision,p_actor,action_name,ARRAY['repairs']);
  RETURN jsonb_build_object('id',i.id,'revision',saved.bridge_edit_revision,'status','saved');
END $edit$;

REVOKE ALL ON FUNCTION mg_document_bridge.lock_edit_item(uuid,uuid,uuid,uuid,bigint),
  mg_document_bridge.valid_civil_date(text),mg_document_bridge.valid_commercial_term(jsonb),
  mg_document_bridge.valid_actual_repair(jsonb),
  mg_document_bridge.save_actual_commercial_terms(uuid,uuid,uuid,uuid,bigint,jsonb),
  mg_document_bridge.save_actual_warranty_metadata(uuid,uuid,uuid,uuid,bigint,text,jsonb),
  mg_document_bridge.save_actual_repair(uuid,uuid,uuid,uuid,bigint,text,text,jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_document_bridge.lock_edit_item(uuid,uuid,uuid,uuid,bigint),
  mg_document_bridge.valid_civil_date(text),mg_document_bridge.valid_commercial_term(jsonb),
  mg_document_bridge.valid_actual_repair(jsonb),
  mg_document_bridge.save_actual_commercial_terms(uuid,uuid,uuid,uuid,bigint,jsonb),
  mg_document_bridge.save_actual_warranty_metadata(uuid,uuid,uuid,uuid,bigint,text,jsonb),
  mg_document_bridge.save_actual_repair(uuid,uuid,uuid,uuid,bigint,text,text,jsonb) TO service_role;


-- LAB ONLY. Actual object lifecycle, separate from guarantee expiration
-- and the existing SAV return_status. Never delete or move an original.
-- Older clients retain their original reads; new candidate reads filter
-- trash explicitly. No production activation is implied.
CREATE FUNCTION mg_document_bridge.prevent_managed_item_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $life$
BEGIN
  IF OLD.bridge_managed_edits THEN
    RAISE EXCEPTION 'managed_item_requires_reversible_removal' USING ERRCODE='42501';
  END IF;
  RETURN OLD;
END $life$;
CREATE TRIGGER z_bridge_prevent_managed_item_delete BEFORE DELETE ON public.items
 FOR EACH ROW EXECUTE FUNCTION mg_document_bridge.prevent_managed_item_delete();
REVOKE EXECUTE ON FUNCTION mg_document_bridge.prevent_managed_item_delete() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_document_bridge.prevent_managed_item_delete() TO service_role;

-- An old client cannot mutate an existing managed item's old file folders.
-- Reads remain available under existing RLS; untracked items retain existing
-- writes. These restrictive policies do not grant any additional access.
-- Marking/cutover still requires a write freeze: checks here do not cover a
-- request already underway at the instant of management activation.
CREATE POLICY bridge_legacy_storage_insert_guard ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(bucket_id NOT IN ('receipts','item-photos') OR NOT EXISTS(
  SELECT 1 FROM public.items i WHERE i.id=public.safe_uuid((storage.foldername(storage.objects.name))[1]) AND i.bridge_managed_edits));
CREATE POLICY bridge_legacy_storage_delete_guard ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
 USING(bucket_id NOT IN ('receipts','item-photos') OR NOT EXISTS(
  SELECT 1 FROM public.items i WHERE i.id=public.safe_uuid((storage.foldername(storage.objects.name))[1]) AND i.bridge_managed_edits));
CREATE POLICY bridge_legacy_storage_update_guard ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(bucket_id NOT IN ('receipts','item-photos') OR NOT EXISTS(
  SELECT 1 FROM public.items i WHERE i.id=public.safe_uuid((storage.foldername(storage.objects.name))[1]) AND i.bridge_managed_edits))
 WITH CHECK(bucket_id NOT IN ('receipts','item-photos') OR NOT EXISTS(
  SELECT 1 FROM public.items i WHERE i.id=public.safe_uuid((storage.foldername(storage.objects.name))[1]) AND i.bridge_managed_edits));

ALTER POLICY bridge_link_read ON mg_document_bridge.links
 USING(EXISTS(SELECT 1 FROM mg_document_bridge.documents d JOIN public.items i ON i.id=links.item_id
   WHERE d.id=links.document_id AND d.scope_key=links.scope_key AND i.bridge_scope_key=links.scope_key
   AND d.trashed_at IS NULL AND i.bridge_trashed_at IS NULL));
CREATE VIEW mg_document_bridge.active_items WITH(security_invoker=true) AS
 SELECT i.id,i.name,i.household_id,i.bridge_edit_revision,i.bridge_possession,i.bridge_possession_date,
   mg_document_bridge.can_manage_scope(i.user_id,i.household_id) AS can_manage
 FROM public.items i WHERE i.bridge_trashed_at IS NULL;
CREATE VIEW mg_document_bridge.item_trash WITH(security_invoker=true) AS
 SELECT i.id,i.name,i.household_id,i.bridge_edit_revision AS revision,i.bridge_trashed_at AS trashed_at
 FROM public.items i WHERE i.bridge_managed_edits AND i.bridge_trashed_at IS NOT NULL
 AND mg_document_bridge.can_manage_scope(i.user_id,i.household_id);
REVOKE ALL ON mg_document_bridge.active_items,mg_document_bridge.item_trash FROM PUBLIC,anon,authenticated;
GRANT SELECT ON mg_document_bridge.active_items,mg_document_bridge.item_trash TO authenticated,service_role;

CREATE FUNCTION mg_document_bridge.change_actual_item_state(
 p_actor uuid,p_item uuid,p_household uuid,p_revision bigint,p_expected_trash timestamptz,p_trash boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $life$
DECLARE i public.items%ROWTYPE; saved public.items%ROWTYPE;
BEGIN
  IF p_actor IS NULL OR p_item IS NULL OR p_revision IS NULL OR p_revision<0
    OR p_revision>=9007199254740991 OR p_trash IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO i FROM public.items WHERE id=p_item FOR UPDATE;
  IF NOT FOUND OR NOT i.bridge_managed_edits OR i.household_id IS DISTINCT FROM p_household
    OR i.bridge_edit_revision<>p_revision OR i.bridge_trashed_at IS DISTINCT FROM p_expected_trash
    OR (p_trash AND i.bridge_trashed_at IS NOT NULL) OR (NOT p_trash AND i.bridge_trashed_at IS NULL)
    OR NOT mg_document_bridge.lock_manage_scope(p_actor,i.user_id,i.household_id) THEN RETURN NULL; END IF;
  UPDATE public.items SET bridge_trashed_at=CASE WHEN p_trash THEN clock_timestamp() ELSE NULL END
    WHERE id=i.id AND bridge_edit_revision=p_revision RETURNING * INTO saved;
  IF NOT FOUND OR saved.bridge_edit_revision<>p_revision+1 THEN RAISE EXCEPTION 'Revision not confirmed'; END IF;
  INSERT INTO mg_document_bridge.item_edit_history(item_id,revision,actor_id,action,changed_keys)
    VALUES(i.id,saved.bridge_edit_revision,p_actor,CASE WHEN p_trash THEN 'item_trashed' ELSE 'item_restored' END,ARRAY['trash']);
  RETURN jsonb_build_object('status',CASE WHEN p_trash THEN 'trashed' ELSE 'restored' END,
    'id',i.id,'revision',saved.bridge_edit_revision,'trashedAt',saved.bridge_trashed_at);
END $life$;

-- A declared change of possession does not delete the item, alter its
-- purchase value, SAV/refund status, warranty or reminders, change ownership,
-- share documents, or assert that a warranty transfers to the new buyer.
CREATE FUNCTION mg_document_bridge.set_actual_possession(
 p_actor uuid,p_item uuid,p_owner uuid,p_household uuid,p_revision bigint,p_possession text,p_date text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $life$
DECLARE i public.items%ROWTYPE; saved public.items%ROWTYPE; declared_date date;
BEGIN
  IF p_possession IS NULL OR p_possession NOT IN ('unspecified','in_possession','sold','donated','discarded','returned') THEN RETURN NULL; END IF;
  IF p_date IS NOT NULL THEN
    IF p_possession='unspecified' OR mg_document_bridge.valid_civil_date(p_date) IS DISTINCT FROM true THEN RETURN NULL; END IF;
    declared_date:=p_date::date;
    IF declared_date>(clock_timestamp() AT TIME ZONE 'Europe/Paris')::date THEN RETURN NULL; END IF;
  END IF;
  i:=mg_document_bridge.lock_edit_item(p_actor,p_item,p_owner,p_household,p_revision);
  IF i.id IS NULL OR (i.bridge_possession=p_possession AND i.bridge_possession_date IS NOT DISTINCT FROM declared_date) THEN RETURN NULL; END IF;
  UPDATE public.items SET bridge_possession=p_possession,bridge_possession_date=declared_date
    WHERE id=i.id AND bridge_edit_revision=p_revision RETURNING * INTO saved;
  IF NOT FOUND OR saved.bridge_edit_revision<>p_revision+1 THEN RAISE EXCEPTION 'Revision not confirmed'; END IF;
  INSERT INTO mg_document_bridge.item_edit_history(item_id,revision,actor_id,action,changed_keys)
    VALUES(i.id,saved.bridge_edit_revision,p_actor,'possession_changed',ARRAY['possession']);
  RETURN jsonb_build_object('status','saved','id',i.id,'revision',saved.bridge_edit_revision);
END $life$;
REVOKE ALL ON FUNCTION mg_document_bridge.change_actual_item_state(uuid,uuid,uuid,bigint,timestamptz,boolean),
 mg_document_bridge.set_actual_possession(uuid,uuid,uuid,uuid,bigint,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_document_bridge.change_actual_item_state(uuid,uuid,uuid,bigint,timestamptz,boolean),
 mg_document_bridge.set_actual_possession(uuid,uuid,uuid,uuid,bigint,text,text) TO service_role;


-- LAB ONLY: resumable DOCUMENT erasure phase for a strictly personal-only
-- synthetic account. Shared/ambiguous scopes stop BEFORE any mutation.
-- Not the account erasure endpoint; Auth, billing, legal retention, shared
-- attribution and external records are outside this experiment.
CREATE TABLE mg_document_bridge.erasure_holds(
  actor_id uuid PRIMARY KEY
);
ALTER TABLE mg_document_bridge.erasure_holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mg_document_bridge.erasure_holds FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON mg_document_bridge.erasure_holds TO authenticated;
GRANT SELECT,INSERT ON mg_document_bridge.erasure_holds TO service_role;
CREATE POLICY bridge_own_erasure_hold ON mg_document_bridge.erasure_holds FOR SELECT TO authenticated
 USING(actor_id=auth.uid());

CREATE TABLE mg_document_bridge.personal_erasure_jobs(
  id uuid PRIMARY KEY,
  actor_id uuid UNIQUE NOT NULL REFERENCES mg_document_bridge.erasure_holds(actor_id) ON DELETE RESTRICT,
  phase text NOT NULL CHECK(phase IN ('prepared','removing','cleaning','documents_erased')),
  item_ids uuid[] NOT NULL,
  document_ids uuid[] NOT NULL,
  files jsonb NOT NULL CHECK(jsonb_typeof(files)='array'),
  file_count integer NOT NULL CHECK(file_count>=0),
  item_count integer NOT NULL CHECK(item_count>=0),
  document_count integer NOT NULL CHECK(document_count>=0)
);
ALTER TABLE mg_document_bridge.personal_erasure_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mg_document_bridge.personal_erasure_jobs FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON mg_document_bridge.personal_erasure_jobs TO service_role;
GRANT UPDATE(phase,item_ids,document_ids,files) ON mg_document_bridge.personal_erasure_jobs TO service_role;

CREATE FUNCTION mg_document_bridge.erasure_held(p_actor uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $hold$
 SELECT EXISTS(SELECT 1 FROM mg_document_bridge.erasure_holds h WHERE h.actor_id=p_actor)
$hold$;
REVOKE ALL ON FUNCTION mg_document_bridge.erasure_held(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_document_bridge.erasure_held(uuid) TO authenticated,service_role;

-- Stop the held synthetic account reading/writing the affected personal
-- area, even with its still-live JWT. Existing permissions for every other
-- user are unchanged. The bridge never revokes Auth or deletes an account.
CREATE POLICY bridge_hold_items ON public.items AS RESTRICTIVE FOR ALL TO authenticated
 USING(NOT mg_document_bridge.erasure_held(auth.uid()))
 WITH CHECK(NOT mg_document_bridge.erasure_held(auth.uid()));
CREATE POLICY bridge_hold_documents ON mg_document_bridge.documents AS RESTRICTIVE FOR SELECT TO authenticated
 USING(NOT mg_document_bridge.erasure_held(auth.uid()));
CREATE POLICY bridge_hold_storage ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
 USING(bucket_id NOT IN ('receipts','item-photos','mg-bridge-originals') OR NOT mg_document_bridge.erasure_held(auth.uid()))
 WITH CHECK(bucket_id NOT IN ('receipts','item-photos','mg-bridge-originals') OR NOT mg_document_bridge.erasure_held(auth.uid()));

CREATE FUNCTION mg_document_bridge.erasure_cleanup_allowed(p_actor uuid,p_kind text,p_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $hold$
 SELECT current_user='service_role' AND EXISTS(
 SELECT 1 FROM mg_document_bridge.personal_erasure_jobs j WHERE j.actor_id=p_actor AND j.phase='cleaning'
 AND ((p_kind='item' AND p_id=ANY(j.item_ids)) OR (p_kind='document' AND p_id=ANY(j.document_ids))))
$hold$;
REVOKE ALL ON FUNCTION mg_document_bridge.erasure_cleanup_allowed(uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_document_bridge.erasure_cleanup_allowed(uuid,text,uuid) TO service_role;

-- All old SQL writers to the affected rows, including SECURITY DEFINER
-- join/create routines, meet these triggers. The private-only fixture has
-- no membership, and cannot join or create a household during the hold.
CREATE FUNCTION mg_document_bridge.guard_held_item() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $hold$
BEGIN
 IF TG_OP='DELETE' THEN
   IF mg_document_bridge.erasure_held(OLD.user_id) THEN
     IF current_user='service_role' THEN
       IF mg_document_bridge.erasure_cleanup_allowed(OLD.user_id,'item',OLD.id) THEN RETURN OLD; END IF;
     END IF;
     RAISE EXCEPTION 'item_erasure_pending' USING ERRCODE='42501';
   END IF;
   RETURN OLD;
 END IF;
 IF mg_document_bridge.erasure_held(NEW.user_id) OR (TG_OP='UPDATE' AND mg_document_bridge.erasure_held(OLD.user_id)) THEN
   RAISE EXCEPTION 'item_erasure_pending' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $hold$;
CREATE TRIGGER a_bridge_guard_held_item BEFORE INSERT OR UPDATE OR DELETE ON public.items
 FOR EACH ROW EXECUTE FUNCTION mg_document_bridge.guard_held_item();

CREATE FUNCTION mg_document_bridge.guard_held_document() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $hold$
BEGIN
 IF TG_OP='DELETE' THEN
   IF mg_document_bridge.erasure_held(OLD.owner_id) THEN
     IF current_user='service_role' THEN
       IF mg_document_bridge.erasure_cleanup_allowed(OLD.owner_id,'document',OLD.id) THEN RETURN OLD; END IF;
     END IF;
     RAISE EXCEPTION 'document_erasure_pending' USING ERRCODE='42501';
   END IF;
   RETURN OLD;
 END IF;
 IF mg_document_bridge.erasure_held(NEW.owner_id) OR (TG_OP='UPDATE' AND mg_document_bridge.erasure_held(OLD.owner_id)) THEN
   RAISE EXCEPTION 'document_erasure_pending' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $hold$;
CREATE TRIGGER a_bridge_guard_held_document BEFORE INSERT OR UPDATE OR DELETE ON mg_document_bridge.documents
 FOR EACH ROW EXECUTE FUNCTION mg_document_bridge.guard_held_document();

CREATE FUNCTION mg_document_bridge.guard_held_membership() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $hold$
BEGIN
 IF mg_document_bridge.erasure_held(NEW.user_id) THEN RAISE EXCEPTION 'account_erasure_pending' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $hold$;
CREATE TRIGGER a_bridge_guard_held_membership BEFORE INSERT OR UPDATE ON public.household_members
 FOR EACH ROW EXECUTE FUNCTION mg_document_bridge.guard_held_membership();
CREATE FUNCTION mg_document_bridge.guard_held_household() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $hold$
BEGIN
 IF mg_document_bridge.erasure_held(NEW.created_by) THEN RAISE EXCEPTION 'account_erasure_pending' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $hold$;
CREATE TRIGGER a_bridge_guard_held_household BEFORE INSERT OR UPDATE ON public.households
 FOR EACH ROW EXECUTE FUNCTION mg_document_bridge.guard_held_household();
REVOKE ALL ON FUNCTION mg_document_bridge.guard_held_item(),mg_document_bridge.guard_held_document(),
 mg_document_bridge.guard_held_membership(),mg_document_bridge.guard_held_household() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_document_bridge.guard_held_item(),mg_document_bridge.guard_held_document(),
 mg_document_bridge.guard_held_membership(),mg_document_bridge.guard_held_household() TO service_role;

-- Also refuse new associations to a held item or document. This prevents
-- privileged fixture link writers from changing the frozen inventory.
CREATE FUNCTION mg_document_bridge.guard_held_link() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $hold$
BEGIN
 IF EXISTS(SELECT 1 FROM public.items i WHERE i.id=NEW.item_id AND mg_document_bridge.erasure_held(i.user_id))
 OR EXISTS(SELECT 1 FROM mg_document_bridge.documents d WHERE d.id=NEW.document_id AND mg_document_bridge.erasure_held(d.owner_id))
 THEN RAISE EXCEPTION 'link_erasure_pending' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $hold$;
CREATE TRIGGER a_bridge_guard_held_link BEFORE INSERT OR UPDATE ON mg_document_bridge.links
 FOR EACH ROW EXECUTE FUNCTION mg_document_bridge.guard_held_link();
REVOKE ALL ON FUNCTION mg_document_bridge.guard_held_link() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_document_bridge.guard_held_link() TO service_role;

-- Only the isolated cleanup transaction may physically remove an exactly
-- inventoried managed item. The old deletion endpoint still cannot do so.
CREATE OR REPLACE FUNCTION mg_document_bridge.prevent_managed_item_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $hold$
BEGIN
 IF OLD.bridge_managed_edits THEN
   IF current_user='service_role' THEN
     IF mg_document_bridge.erasure_cleanup_allowed(OLD.user_id,'item',OLD.id) THEN RETURN OLD; END IF;
   END IF;
   RAISE EXCEPTION 'managed_item_requires_reversible_removal' USING ERRCODE='42501';
 END IF;
 RETURN OLD;
END $hold$;

-- Strict scope gate: any shared attribution, existing or former household,
-- or cross-account intervention/journal blocks the personal-only path.
CREATE FUNCTION mg_document_bridge.personal_erasure_scope_clear(p_actor uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $erase$
 SELECT p_actor IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM public.household_members m WHERE m.user_id=p_actor)
 AND NOT EXISTS(SELECT 1 FROM public.households h WHERE h.created_by=p_actor)
 AND NOT EXISTS(SELECT 1 FROM public.items i WHERE i.user_id=p_actor AND i.household_id IS NOT NULL)
 AND NOT EXISTS(SELECT 1 FROM mg_document_bridge.documents d WHERE d.owner_id=p_actor AND d.household_id IS NOT NULL)
 AND NOT EXISTS(SELECT 1 FROM mg_document_bridge.item_edit_history h JOIN public.items i ON i.id=h.item_id
   WHERE h.actor_id=p_actor AND (i.user_id<>p_actor OR i.household_id IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM mg_document_bridge.document_history h JOIN mg_document_bridge.documents d ON d.id=h.document_id
   WHERE h.actor_id=p_actor AND (d.owner_id<>p_actor OR d.household_id IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM public.maintenance_entries m JOIN public.items i ON i.id=m.item_id
   WHERE m.created_by=p_actor AND (i.user_id<>p_actor OR i.household_id IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM public.maintenance_entries m JOIN public.items i ON i.id=m.item_id
   WHERE i.user_id=p_actor AND i.household_id IS NULL AND m.created_by<>p_actor)
$erase$;

-- Inventory is derived from actual storage metadata, not client paths.
-- For legacy files, a foreign/unknown uploader is ambiguous and blocks
-- preparation. Independent documents have a verified owner and hash.
-- The local service worker re-reads and hashes every file before removal.
CREATE FUNCTION mg_document_bridge.personal_erasure_inventory(p_actor uuid,p_items uuid[],p_documents uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $erase$
DECLARE result jsonb;
BEGIN
 IF p_actor IS NULL OR p_items IS NULL OR p_documents IS NULL THEN RETURN NULL; END IF;
 -- Actor-owned storage outside the enumerated private folders is not guessed.
 IF EXISTS(SELECT 1 FROM storage.objects o
   WHERE coalesce(to_jsonb(o)->>'owner_id',to_jsonb(o)->>'owner')=p_actor::text
    AND ((o.bucket_id IN ('receipts','item-photos') AND public.safe_uuid(split_part(o.name,'/',1))=ANY(p_items))
       OR (o.bucket_id='mg-bridge-originals' AND o.name LIKE 'documents/%' AND public.safe_uuid(split_part(o.name,'/',2))=ANY(p_documents))) IS NOT TRUE)
 THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id IN ('receipts','item-photos')
   AND public.safe_uuid(split_part(o.name,'/',1))=ANY(p_items)
   AND (split_part(o.name,'/',2) IN ('','.','..') OR split_part(o.name,'/',3)<>'' OR o.name~'[[:cntrl:]]'
    OR position(chr(92) IN o.name)>0 OR o.name LIKE '%/' OR length(o.name)>1024
    OR coalesce(to_jsonb(o)->>'owner_id',to_jsonb(o)->>'owner','')<>p_actor::text))
 THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM storage.objects o JOIN mg_document_bridge.documents d ON d.storage_key=o.name
   WHERE o.bucket_id='mg-bridge-originals' AND d.id=ANY(p_documents)
   AND coalesce(to_jsonb(o)->>'owner_id',to_jsonb(o)->>'owner',p_actor::text)<>p_actor::text)
 THEN RETURN NULL; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('bucket',x.bucket,'path',x.path,'objectId',x.object_id,
   'version',x.version,'expectedSize',x.byte_size,'expectedHash',x.sha256) ORDER BY x.bucket,x.path),'[]'::jsonb)
 INTO result FROM (
  SELECT o.bucket_id AS bucket,o.name AS path,o.id AS object_id,o.updated_at AS version,
   CASE WHEN (o.metadata->>'size')~'^[0-9]{1,10}$' THEN (o.metadata->>'size')::bigint ELSE NULL END AS byte_size,
   NULL::text AS sha256
  FROM storage.objects o WHERE o.bucket_id IN ('receipts','item-photos') AND public.safe_uuid(split_part(o.name,'/',1))=ANY(p_items)
  UNION ALL
  SELECT o.bucket_id,o.name,o.id,o.updated_at,d.byte_size,d.sha256
  FROM storage.objects o JOIN mg_document_bridge.documents d ON d.storage_key=o.name
   WHERE o.bucket_id='mg-bridge-originals' AND d.id=ANY(p_documents)
 ) x;
 IF jsonb_array_length(result)>500 OR EXISTS(SELECT 1 FROM jsonb_array_elements(result) r
   WHERE (r->>'expectedSize') IS NULL OR (r->>'expectedSize')::bigint NOT BETWEEN 1 AND 33554432
   OR r->>'objectId' IS NULL OR r->>'version' IS NULL)
 THEN RETURN NULL; END IF;
 RETURN result;
END $erase$;

CREATE FUNCTION mg_document_bridge.prepare_personal_erasure(p_actor uuid,p_job uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $erase$
DECLARE its uuid[]; docs uuid[]; files jsonb; prior mg_document_bridge.personal_erasure_jobs%ROWTYPE;
BEGIN
 IF p_actor IS NULL OR p_job IS NULL THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('personal-erasure:'||p_actor::text,0));
 SELECT * INTO prior FROM mg_document_bridge.personal_erasure_jobs WHERE actor_id=p_actor;
 IF FOUND THEN
   IF prior.id<>p_job THEN RETURN NULL; END IF;
   RETURN to_jsonb(prior);
 END IF;
 -- Local rehearsal only: table-level locks keep the exact row inventory
 -- consistent. A production rollout needs a scoped cutover/write freeze.
 LOCK TABLE public.households,public.household_members,public.items,
   mg_document_bridge.documents,mg_document_bridge.links IN SHARE ROW EXCLUSIVE MODE;
 IF NOT mg_document_bridge.personal_erasure_scope_clear(p_actor) THEN RETURN NULL; END IF;
 SELECT coalesce(array_agg(id ORDER BY id),'{}') INTO its FROM public.items WHERE user_id=p_actor AND household_id IS NULL;
 SELECT coalesce(array_agg(id ORDER BY id),'{}') INTO docs FROM mg_document_bridge.documents WHERE owner_id=p_actor AND household_id IS NULL;
 IF cardinality(its)>100 OR cardinality(docs)>250 THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM mg_document_bridge.links l WHERE (l.item_id=ANY(its)) IS DISTINCT FROM (l.document_id=ANY(docs)))
 THEN RETURN NULL; END IF;
 files:=mg_document_bridge.personal_erasure_inventory(p_actor,its,docs);
 IF files IS NULL OR (SELECT count(*) FROM jsonb_array_elements(files) r WHERE r->>'bucket'='mg-bridge-originals')<>cardinality(docs)
 THEN RETURN NULL; END IF;
 INSERT INTO mg_document_bridge.erasure_holds(actor_id) VALUES(p_actor);
 INSERT INTO mg_document_bridge.personal_erasure_jobs(id,actor_id,phase,item_ids,document_ids,files,file_count,item_count,document_count)
 VALUES(p_job,p_actor,'prepared',its,docs,files,jsonb_array_length(files),cardinality(its),cardinality(docs)) RETURNING * INTO prior;
 RETURN to_jsonb(prior);
END $erase$;

-- Seal all byte fingerprints before any irreversible storage removal.
-- A lost response after sealing can be resumed from the same manifest.
CREATE FUNCTION mg_document_bridge.seal_personal_erasure(p_actor uuid,p_job uuid,p_verified jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $erase$
DECLARE j mg_document_bridge.personal_erasure_jobs%ROWTYPE; inv jsonb; n integer;
BEGIN
 SELECT * INTO j FROM mg_document_bridge.personal_erasure_jobs WHERE id=p_job AND actor_id=p_actor FOR UPDATE;
 IF NOT FOUND OR j.phase<>'prepared' OR jsonb_typeof(p_verified) IS DISTINCT FROM 'array'
   OR jsonb_array_length(p_verified)<>j.file_count OR NOT mg_document_bridge.personal_erasure_scope_clear(p_actor)
 THEN RETURN NULL; END IF;
 inv:=mg_document_bridge.personal_erasure_inventory(p_actor,j.item_ids,j.document_ids);
 IF inv IS DISTINCT FROM j.files THEN RETURN NULL; END IF;
 FOR n IN 0..j.file_count-1 LOOP
  IF (p_verified->n)-'verifiedHash' IS DISTINCT FROM j.files->n
   OR coalesce(p_verified->n->>'verifiedHash','') !~ '^[a-f0-9]{64}$'
   OR (j.files->n->>'expectedHash' IS NOT NULL AND p_verified->n->>'verifiedHash' IS DISTINCT FROM j.files->n->>'expectedHash')
  THEN RETURN NULL; END IF;
 END LOOP;
 UPDATE mg_document_bridge.personal_erasure_jobs SET files=p_verified,phase='removing' WHERE id=p_job RETURNING * INTO j;
 RETURN to_jsonb(j);
END $erase$;

-- Reconcile the remaining storage inventory against the sealed manifest.
-- Missing planned files may represent a confirmed or interrupted removal.
-- An unexpected path/metadata version invalidates the plan.
CREATE FUNCTION mg_document_bridge.remaining_personal_erasure(p_actor uuid,p_job uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $erase$
DECLARE j mg_document_bridge.personal_erasure_jobs%ROWTYPE; inv jsonb;
BEGIN
 SELECT * INTO j FROM mg_document_bridge.personal_erasure_jobs WHERE id=p_job AND actor_id=p_actor;
 IF NOT FOUND OR j.phase<>'removing' OR NOT mg_document_bridge.personal_erasure_scope_clear(p_actor) THEN RETURN NULL; END IF;
 inv:=mg_document_bridge.personal_erasure_inventory(p_actor,j.item_ids,j.document_ids);
 IF inv IS NULL OR EXISTS(SELECT 1 FROM jsonb_array_elements(inv) r
  WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j.files) f WHERE f-'verifiedHash'=r))
 THEN RETURN NULL; END IF;
 RETURN inv;
END $erase$;

-- No direct SQL deletion of storage.objects. Remove bytes through the
-- Storage API, then require zero matching storage metadata. All relational
-- cleanup is atomic and only affects the exact frozen personal inventory.
GRANT DELETE ON mg_document_bridge.links,mg_document_bridge.document_history,
 mg_document_bridge.item_edit_history,mg_document_bridge.documents TO service_role;
CREATE FUNCTION mg_document_bridge.finish_personal_erasure(p_actor uuid,p_job uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $erase$
DECLARE j mg_document_bridge.personal_erasure_jobs%ROWTYPE; its uuid[]; docs uuid[]; inv jsonb;
BEGIN
 SELECT * INTO j FROM mg_document_bridge.personal_erasure_jobs WHERE id=p_job AND actor_id=p_actor FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF j.phase='documents_erased' THEN RETURN to_jsonb(j); END IF;
 IF j.phase<>'removing' THEN RETURN NULL; END IF;
 LOCK TABLE public.households,public.household_members,public.items,
   mg_document_bridge.documents,mg_document_bridge.links IN SHARE ROW EXCLUSIVE MODE;
 inv:=mg_document_bridge.remaining_personal_erasure(p_actor,p_job);
 IF inv IS DISTINCT FROM '[]'::jsonb THEN RETURN NULL; END IF;
 SELECT coalesce(array_agg(id ORDER BY id),'{}') INTO its FROM public.items WHERE user_id=p_actor AND household_id IS NULL;
 SELECT coalesce(array_agg(id ORDER BY id),'{}') INTO docs FROM mg_document_bridge.documents WHERE owner_id=p_actor AND household_id IS NULL;
 IF its IS DISTINCT FROM j.item_ids OR docs IS DISTINCT FROM j.document_ids THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM mg_document_bridge.links l WHERE (l.item_id=ANY(its)) IS DISTINCT FROM (l.document_id=ANY(docs)))
 THEN RETURN NULL; END IF;
 UPDATE mg_document_bridge.personal_erasure_jobs SET phase='cleaning' WHERE id=p_job;
 DELETE FROM mg_document_bridge.links WHERE item_id=ANY(its) AND document_id=ANY(docs);
 DELETE FROM mg_document_bridge.item_edit_history WHERE item_id=ANY(its);
 DELETE FROM mg_document_bridge.document_history WHERE document_id=ANY(docs);
 DELETE FROM mg_document_bridge.documents WHERE id=ANY(docs) AND owner_id=p_actor AND household_id IS NULL;
 DELETE FROM public.items WHERE id=ANY(its) AND user_id=p_actor AND household_id IS NULL;
 -- Keep only counts and request state for the still-pending account-level
 -- procedure. No paths, fingerprints or item identifiers after completion.
 UPDATE mg_document_bridge.personal_erasure_jobs SET phase='documents_erased',files='[]',item_ids='{}',document_ids='{}'
  WHERE id=p_job RETURNING * INTO j;
 RETURN to_jsonb(j);
END $erase$;
REVOKE ALL ON FUNCTION mg_document_bridge.personal_erasure_scope_clear(uuid),
 mg_document_bridge.personal_erasure_inventory(uuid,uuid[],uuid[]),
 mg_document_bridge.prepare_personal_erasure(uuid,uuid),
 mg_document_bridge.seal_personal_erasure(uuid,uuid,jsonb),
 mg_document_bridge.remaining_personal_erasure(uuid,uuid),
 mg_document_bridge.finish_personal_erasure(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_document_bridge.personal_erasure_scope_clear(uuid),
 mg_document_bridge.personal_erasure_inventory(uuid,uuid[],uuid[]),
 mg_document_bridge.prepare_personal_erasure(uuid,uuid),
 mg_document_bridge.seal_personal_erasure(uuid,uuid,jsonb),
 mg_document_bridge.remaining_personal_erasure(uuid,uuid),
 mg_document_bridge.finish_personal_erasure(uuid,uuid) TO service_role;


-- LAB ONLY. Read-only account-level inventory, NOT a permission to erase.
-- The caller derives the actor and verified email from Auth. Discover
-- former as well as current scopes; never select a replacement owner.
-- This statement returns aggregate counts, no names/paths/tokens/values.
CREATE FUNCTION mg_document_bridge.review_account_erasure(p_actor uuid,p_verified_email text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $review$
DECLARE result jsonb;
BEGIN
 IF p_actor IS NULL OR p_verified_email IS NULL OR btrim(p_verified_email)='' THEN RETURN NULL; END IF;
 WITH
 actor_items AS (SELECT id,user_id,household_id FROM public.items WHERE user_id=p_actor),
 actor_docs AS (SELECT id,owner_id,household_id FROM mg_document_bridge.documents WHERE owner_id=p_actor),
 actor_files AS (
   SELECT o.bucket_id,o.name,
     CASE
       WHEN o.bucket_id IN ('receipts','item-photos') AND split_part(o.name,'/',2) NOT IN ('','.','..')
         AND array_length(string_to_array(o.name,'/'),1)=2 AND position(chr(92) IN o.name)=0
         AND o.name !~ '[[:cntrl:]]' AND length(o.name)<=1024
       THEN i.household_id
       WHEN o.bucket_id='mg-bridge-originals' THEN d.household_id ELSE NULL END AS household_id,
     CASE
       WHEN o.bucket_id IN ('receipts','item-photos') AND i.id IS NOT NULL AND i.user_id=p_actor
         AND split_part(o.name,'/',2) NOT IN ('','.','..') AND array_length(string_to_array(o.name,'/'),1)=2
         AND position(chr(92) IN o.name)=0 AND o.name !~ '[[:cntrl:]]' AND length(o.name)<=1024
         AND i.household_id IS NULL THEN 'personal'
       WHEN o.bucket_id IN ('receipts','item-photos') AND i.id IS NOT NULL AND i.household_id IS NOT NULL
         AND split_part(o.name,'/',2) NOT IN ('','.','..') AND array_length(string_to_array(o.name,'/'),1)=2
         AND position(chr(92) IN o.name)=0 AND o.name !~ '[[:cntrl:]]' AND length(o.name)<=1024 THEN 'shared'
       WHEN o.bucket_id='mg-bridge-originals' AND d.id IS NOT NULL AND d.owner_id=p_actor AND d.household_id IS NULL THEN 'personal'
       WHEN o.bucket_id='mg-bridge-originals' AND d.id IS NOT NULL AND d.household_id IS NOT NULL THEN 'shared'
       ELSE 'unresolved'
     END AS classification
   FROM storage.objects o
   LEFT JOIN public.items i ON o.bucket_id IN ('receipts','item-photos') AND i.id=public.safe_uuid(split_part(o.name,'/',1))
   LEFT JOIN mg_document_bridge.documents d ON o.bucket_id='mg-bridge-originals' AND d.storage_key=o.name
   WHERE coalesce(to_jsonb(o)->>'owner_id',to_jsonb(o)->>'owner')=p_actor::text
 ),
 scopes AS (
   SELECT household_id AS id FROM public.household_members WHERE user_id=p_actor
   UNION SELECT id FROM public.households WHERE created_by=p_actor
   UNION SELECT household_id FROM actor_items WHERE household_id IS NOT NULL
   UNION SELECT household_id FROM actor_docs WHERE household_id IS NOT NULL
   UNION SELECT i.household_id FROM mg_document_bridge.item_edit_history h JOIN public.items i ON i.id=h.item_id
      WHERE h.actor_id=p_actor AND i.household_id IS NOT NULL
   UNION SELECT d.household_id FROM mg_document_bridge.document_history h JOIN mg_document_bridge.documents d ON d.id=h.document_id
      WHERE h.actor_id=p_actor AND d.household_id IS NOT NULL
   UNION SELECT i.household_id FROM public.maintenance_entries m JOIN public.items i ON i.id=m.item_id
      WHERE m.created_by=p_actor AND i.household_id IS NOT NULL
   UNION SELECT household_id FROM actor_files WHERE household_id IS NOT NULL
 ),
 scope_counts AS (
   SELECT s.id,h.created_by=p_actor AS creator,
     EXISTS(SELECT 1 FROM public.household_members m WHERE m.household_id=s.id AND m.user_id=p_actor) AS member,
     (SELECT count(*) FROM public.household_members m WHERE m.household_id=s.id AND m.user_id<>p_actor) AS other_members,
     (SELECT count(*) FROM public.items i WHERE i.household_id=s.id) AS all_items,
     (SELECT count(*) FROM mg_document_bridge.documents d WHERE d.household_id=s.id) AS all_documents,
     (SELECT count(*) FROM actor_items i WHERE i.household_id=s.id) AS attributed_items,
     (SELECT count(*) FROM actor_docs d WHERE d.household_id=s.id) AS attributed_documents
   FROM scopes s LEFT JOIN public.households h ON h.id=s.id
 ),
 counts AS (
  SELECT
    (SELECT count(*) FROM actor_items WHERE household_id IS NULL) AS personal_items,
    (SELECT count(*) FROM actor_docs WHERE household_id IS NULL) AS personal_documents,
    (SELECT count(*) FROM scope_counts) AS related_households,
    (SELECT count(*) FROM scope_counts WHERE member AND other_members>0) AS current_shared,
    (SELECT count(*) FROM scope_counts WHERE member AND other_members=0) AS current_sole,
    (SELECT count(*) FROM scope_counts WHERE NOT member AND other_members>0) AS nonmember_with_members,
    (SELECT count(*) FROM scope_counts WHERE NOT member AND other_members=0) AS no_remaining_members,
    (SELECT count(*) FROM scope_counts WHERE creator) AS created_households,
    (SELECT coalesce(sum(all_items),0) FROM scope_counts) AS all_shared_items,
    (SELECT coalesce(sum(all_documents),0) FROM scope_counts) AS all_shared_documents,
    (SELECT coalesce(sum(attributed_items),0) FROM scope_counts) AS attributed_shared_items,
    (SELECT coalesce(sum(attributed_documents),0) FROM scope_counts) AS attributed_shared_documents,
    (SELECT count(*) FROM public.apple_household_entitlements WHERE purchaser_id=p_actor) AS apple_rows,
    (SELECT count(*) FROM public.google_play_household_entitlements WHERE purchaser_id=p_actor) AS google_rows,
    (SELECT count(*) FROM public.store_checkout_reservations WHERE purchaser_id=p_actor) AS checkout_rows,
    (SELECT count(*) FROM actor_files WHERE classification='personal') AS actor_personal_files,
    (SELECT count(*) FROM actor_files WHERE classification='shared') AS actor_shared_files,
    (SELECT count(*) FROM actor_files WHERE classification='unresolved') AS actor_unresolved_files,
    (SELECT count(*) FROM storage.objects o JOIN actor_items i ON i.id=public.safe_uuid(split_part(o.name,'/',1))
      WHERE i.household_id IS NULL AND o.bucket_id IN ('receipts','item-photos')
        AND coalesce(to_jsonb(o)->>'owner_id',to_jsonb(o)->>'owner','')<>p_actor::text) AS ambiguous_personal_files,
    (SELECT count(*) FROM mg_document_bridge.item_edit_history h JOIN public.items i ON i.id=h.item_id
       WHERE h.actor_id=p_actor AND (i.user_id<>p_actor OR i.household_id IS NOT NULL)) AS external_item_history,
    (SELECT count(*) FROM mg_document_bridge.document_history h JOIN mg_document_bridge.documents d ON d.id=h.document_id
       WHERE h.actor_id=p_actor AND (d.owner_id<>p_actor OR d.household_id IS NOT NULL)) AS external_document_history,
    (SELECT count(*) FROM public.maintenance_entries m JOIN public.items i ON i.id=m.item_id
       WHERE m.created_by=p_actor AND (i.user_id<>p_actor OR i.household_id IS NOT NULL)) AS external_maintenance,
    (SELECT count(*) FROM public.maintenance_entries m JOIN actor_items i ON i.id=m.item_id
       WHERE i.household_id IS NULL AND m.created_by<>p_actor) AS other_person_maintenance,
    (SELECT count(*) FROM public.household_invitations WHERE invited_by=p_actor OR accepted_by=p_actor OR lower(email)=lower(p_verified_email)) AS invitations,
    (SELECT count(*) FROM public.member_profiles WHERE user_id=p_actor) AS profiles,
    (SELECT count(*) FROM public.support_requests WHERE user_id=p_actor OR lower(email)=lower(p_verified_email)) AS support_requests
 )
 SELECT to_jsonb(c)||jsonb_build_object(
   'reviewOnly',true,
   'canEraseAccount',false,
   'requiresSharedReview', c.related_households>0 OR c.external_item_history>0 OR c.external_document_history>0 OR c.external_maintenance>0,
   'requiresInvitationReview', c.invitations>0,
   'requiresInventoryReview', c.actor_unresolved_files>0 OR c.ambiguous_personal_files>0 OR c.other_person_maintenance>0,
   'requiresStoreReview', c.apple_rows>0 OR c.google_rows>0 OR c.checkout_rows>0,
   'personalDocumentPhaseCandidate', mg_document_bridge.personal_erasure_scope_clear(p_actor)
       AND c.related_households=0 AND c.actor_unresolved_files=0 AND c.ambiguous_personal_files=0
       AND c.other_person_maintenance=0 AND c.invitations=0 AND c.apple_rows=0 AND c.google_rows=0 AND c.checkout_rows=0
 ) INTO result FROM counts c;
 RETURN result;
END $review$;
REVOKE ALL ON FUNCTION mg_document_bridge.review_account_erasure(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_document_bridge.review_account_erasure(uuid,text) TO service_role;


-- LAB ONLY. Voluntary departure of a simple current member. This is not
-- account erasure and never transfers attribution or an entitlement.
-- Cases with personal data in common records require separate decisions.
CREATE FUNCTION mg_document_bridge.leave_simple_shared_household(
 p_actor uuid,p_verified_email text,p_household uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $exit$
DECLARE h public.households%ROWTYPE; review jsonb; removed integer;
BEGIN
 IF p_actor IS NULL OR p_household IS NULL OR p_verified_email IS NULL OR btrim(p_verified_email)=''
   OR mg_document_bridge.erasure_held(p_actor) THEN RETURN NULL; END IF;
 -- Disposable-only table locks. Production needs a scoped protocol and
 -- coordination with in-flight Storage and external payment operations.
 LOCK TABLE public.households,public.household_members,public.items,
   mg_document_bridge.documents,mg_document_bridge.links,
   mg_document_bridge.item_edit_history,mg_document_bridge.document_history,
   public.maintenance_entries,public.household_invitations,
   public.apple_household_entitlements,public.google_play_household_entitlements,
   public.store_checkout_reservations,storage.objects IN SHARE ROW EXCLUSIVE MODE;
 SELECT * INTO h FROM public.households WHERE id=p_household FOR UPDATE;
 IF NOT FOUND OR h.created_by=p_actor OR NOT EXISTS(
   SELECT 1 FROM public.household_members m WHERE m.household_id=p_household AND m.user_id=h.created_by
 ) OR NOT EXISTS(
   SELECT 1 FROM public.household_members m WHERE m.household_id=p_household AND m.user_id=p_actor
 ) THEN RETURN NULL; END IF;
 review:=mg_document_bridge.review_account_erasure(p_actor,p_verified_email);
 IF review IS NULL OR review->>'related_households'<>'1' OR review->>'current_shared'<>'1'
   OR review->>'created_households'<>'0' OR review->>'attributed_shared_items'<>'0'
   OR review->>'attributed_shared_documents'<>'0' OR review->>'actor_shared_files'<>'0'
   OR review->>'external_item_history'<>'0' OR review->>'external_document_history'<>'0'
   OR review->>'external_maintenance'<>'0'
   OR review->>'requiresInventoryReview' IS DISTINCT FROM 'false'
   OR review->>'requiresStoreReview' IS DISTINCT FROM 'false'
   OR review->>'requiresInvitationReview' IS DISTINCT FROM 'false'
 THEN RETURN NULL; END IF;
 DELETE FROM public.household_members WHERE household_id=p_household AND user_id=p_actor;
 GET DIAGNOSTICS removed=ROW_COUNT;
 IF removed<>1 THEN RAISE EXCEPTION 'Departure not confirmed'; END IF;
 RETURN jsonb_build_object('status','left','householdId',p_household,'accountDeleted',false);
END $exit$;
REVOKE ALL ON FUNCTION mg_document_bridge.leave_simple_shared_household(uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_document_bridge.leave_simple_shared_household(uuid,text,uuid) TO service_role;


-- LAB ONLY. Two-party consent for administrative attribution of already
-- shared records, not a transfer of property, authorship, plan or payment.
-- No effect on bytes, private records, or Auth. Both parties must remain
-- members at acceptance. Use existing family attribution eligibility.
CREATE TABLE mg_document_bridge.shared_handoff_requests(
 id uuid PRIMARY KEY,
 household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE RESTRICT,
 from_actor uuid NOT NULL,
 to_actor uuid NOT NULL,
 inventory jsonb NOT NULL CHECK(jsonb_typeof(inventory)='object'),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','accepted','cancelled')),
 expires_at timestamptz NOT NULL DEFAULT (clock_timestamp()+interval '30 minutes'),
 accepted_at timestamptz,
 CHECK(from_actor<>to_actor)
);
ALTER TABLE mg_document_bridge.shared_handoff_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mg_document_bridge.shared_handoff_requests FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON mg_document_bridge.shared_handoff_requests TO service_role;
GRANT UPDATE(state,accepted_at) ON mg_document_bridge.shared_handoff_requests TO service_role;

CREATE FUNCTION mg_document_bridge.shared_handoff_inventory(p_actor uuid,p_recipient uuid,p_household uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $hand$
DECLARE it jsonb; docs jsonb; links jsonb; files jsonb; h public.households%ROWTYPE;
BEGIN
 IF p_actor IS NULL OR p_recipient IS NULL OR p_actor=p_recipient OR p_household IS NULL
  OR mg_document_bridge.erasure_held(p_actor) OR mg_document_bridge.erasure_held(p_recipient) THEN RETURN NULL; END IF;
 SELECT * INTO h FROM public.households WHERE id=p_household;
 -- Keep the actual plan eligibility unchanged; never fabricate a paid plan
 -- or move an entitlement to let the attribution pass.
 IF NOT FOUND OR h.plan<>'famille' OR h.created_by=p_actor
  OR NOT EXISTS(SELECT 1 FROM public.household_members WHERE household_id=p_household AND user_id=h.created_by)
  OR NOT EXISTS(SELECT 1 FROM public.household_members WHERE household_id=p_household AND user_id=p_actor)
  OR NOT EXISTS(SELECT 1 FROM public.household_members WHERE household_id=p_household AND user_id=p_recipient)
 THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.apple_household_entitlements WHERE purchaser_id=p_actor)
  OR EXISTS(SELECT 1 FROM public.google_play_household_entitlements WHERE purchaser_id=p_actor)
  OR EXISTS(SELECT 1 FROM public.store_checkout_reservations WHERE purchaser_id=p_actor)
 THEN RETURN NULL; END IF;
 -- Only managed, active objects and active documents. No changing an
 -- unknown historical owner, a trashed object, or a standalone private file.
 IF EXISTS(SELECT 1 FROM public.items WHERE user_id=p_actor AND household_id=p_household
   AND (NOT bridge_managed_edits OR bridge_trashed_at IS NOT NULL))
 OR EXISTS(SELECT 1 FROM mg_document_bridge.documents WHERE owner_id=p_actor AND household_id=p_household AND trashed_at IS NOT NULL)
 THEN RETURN NULL; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'revision',bridge_edit_revision) ORDER BY id),'[]')
 INTO it FROM public.items WHERE user_id=p_actor AND household_id=p_household;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'revision',lifecycle_revision,'sha256',sha256,'byteSize',byte_size) ORDER BY id),'[]')
 INTO docs FROM mg_document_bridge.documents WHERE owner_id=p_actor AND household_id=p_household;
 IF jsonb_array_length(it)+jsonb_array_length(docs)=0 OR jsonb_array_length(it)>100 OR jsonb_array_length(docs)>250 THEN RETURN NULL; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('itemId',l.item_id,'documentId',l.document_id) ORDER BY l.item_id,l.document_id),'[]')
 INTO links FROM mg_document_bridge.links l WHERE l.item_id IN(SELECT (v->>'id')::uuid FROM jsonb_array_elements(it) v)
 OR l.document_id IN(SELECT (v->>'id')::uuid FROM jsonb_array_elements(docs) v);
 IF jsonb_array_length(links)>1000 THEN RETURN NULL; END IF;
 -- Check that all independent originals are still registered. Capture
 -- actual legacy metadata as well, but never move/delete those bytes.
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(docs) v WHERE NOT EXISTS(
   SELECT 1 FROM storage.objects o JOIN mg_document_bridge.documents d ON d.storage_key=o.name
   WHERE o.bucket_id='mg-bridge-originals' AND d.id=(v->>'id')::uuid))
 THEN RETURN NULL; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('bucket',o.bucket_id,'objectId',o.id,'path',o.name,'version',o.updated_at)
   ORDER BY o.bucket_id,o.name),'[]') INTO files FROM storage.objects o
 WHERE (o.bucket_id IN ('receipts','item-photos') AND public.safe_uuid(split_part(o.name,'/',1)) IN
    (SELECT (v->>'id')::uuid FROM jsonb_array_elements(it) v))
 OR (o.bucket_id='mg-bridge-originals' AND o.name IN
    (SELECT d.storage_key FROM mg_document_bridge.documents d WHERE d.id IN(SELECT (v->>'id')::uuid FROM jsonb_array_elements(docs) v)));
 IF jsonb_array_length(files)>500 THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('items',it,'documents',docs,'links',links,'files',files);
END $hand$;

-- Same disposable lock order for prepare and accept. No broad locks in
-- hosted databases; cutover protocol remains required.
CREATE FUNCTION mg_document_bridge.lock_handoff_tables() RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $hand$
BEGIN
 LOCK TABLE public.households,public.household_members,public.items,
   mg_document_bridge.documents,mg_document_bridge.links,
   mg_document_bridge.item_edit_history,mg_document_bridge.document_history,
   public.maintenance_entries,public.household_invitations,
   public.apple_household_entitlements,public.google_play_household_entitlements,
   public.store_checkout_reservations,storage.objects IN SHARE ROW EXCLUSIVE MODE;
END $hand$;

CREATE FUNCTION mg_document_bridge.prepare_shared_handoff(p_actor uuid,p_recipient uuid,p_household uuid,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $hand$
DECLARE inv jsonb;
BEGIN
 IF p_request IS NULL THEN RETURN NULL; END IF;
 PERFORM mg_document_bridge.lock_handoff_tables();
 inv:=mg_document_bridge.shared_handoff_inventory(p_actor,p_recipient,p_household);
 IF inv IS NULL THEN RETURN NULL; END IF;
 INSERT INTO mg_document_bridge.shared_handoff_requests(id,household_id,from_actor,to_actor,inventory)
 VALUES(p_request,p_household,p_actor,p_recipient,inv) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('status','pending','requestId',p_request,'items',jsonb_array_length(inv->'items'),
   'documents',jsonb_array_length(inv->'documents'),'accountDeleted',false);
END $hand$;

-- Review is bound to the exact recipient, not a browser-supplied actor.
-- Return counts and household only; no filename/hash/private payload.
CREATE FUNCTION mg_document_bridge.inspect_shared_handoff(p_actor uuid,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $hand$
DECLARE r mg_document_bridge.shared_handoff_requests%ROWTYPE;
BEGIN
 SELECT * INTO r FROM mg_document_bridge.shared_handoff_requests WHERE id=p_request AND to_actor=p_actor AND state='pending' AND expires_at>clock_timestamp();
 IF NOT FOUND OR mg_document_bridge.shared_handoff_inventory(r.from_actor,r.to_actor,r.household_id) IS DISTINCT FROM r.inventory THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('status','pending','requestId',r.id,'householdId',r.household_id,
   'items',jsonb_array_length(r.inventory->'items'),'documents',jsonb_array_length(r.inventory->'documents'),'accountDeleted',false);
END $hand$;

CREATE FUNCTION mg_document_bridge.cancel_shared_handoff(p_actor uuid,p_request uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $hand$
BEGIN
 UPDATE mg_document_bridge.shared_handoff_requests SET state='cancelled'
 WHERE id=p_request AND from_actor=p_actor AND state='pending';
 RETURN FOUND;
END $hand$;

-- Atomic metadata change only, using the existing plan/attribution
-- trigger. Increment each revision so open forms cannot overwrite it.
GRANT UPDATE(owner_id) ON mg_document_bridge.documents TO service_role;
CREATE FUNCTION mg_document_bridge.accept_shared_handoff(p_actor uuid,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $hand$
DECLARE r mg_document_bridge.shared_handoff_requests%ROWTYPE; inv jsonb; n integer;
BEGIN
 IF p_actor IS NULL OR p_request IS NULL THEN RETURN NULL; END IF;
 PERFORM mg_document_bridge.lock_handoff_tables();
 SELECT * INTO r FROM mg_document_bridge.shared_handoff_requests WHERE id=p_request AND to_actor=p_actor FOR UPDATE;
 IF NOT FOUND OR r.state<>'pending' OR r.expires_at<=clock_timestamp() THEN RETURN NULL; END IF;
 inv:=mg_document_bridge.shared_handoff_inventory(r.from_actor,r.to_actor,r.household_id);
 IF inv IS DISTINCT FROM r.inventory THEN RETURN NULL; END IF;
 UPDATE public.items SET user_id=p_actor WHERE household_id=r.household_id AND user_id=r.from_actor
   AND id IN(SELECT (v->>'id')::uuid FROM jsonb_array_elements(inv->'items') v);
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>jsonb_array_length(inv->'items') THEN RAISE EXCEPTION 'Attribution mismatch'; END IF;
 UPDATE mg_document_bridge.documents SET owner_id=p_actor,lifecycle_revision=lifecycle_revision+1
   WHERE household_id=r.household_id AND owner_id=r.from_actor
   AND id IN(SELECT (v->>'id')::uuid FROM jsonb_array_elements(inv->'documents') v);
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>jsonb_array_length(inv->'documents') THEN RAISE EXCEPTION 'Attribution mismatch'; END IF;
 UPDATE mg_document_bridge.shared_handoff_requests SET state='accepted',accepted_at=clock_timestamp() WHERE id=p_request;
 RETURN jsonb_build_object('status','accepted','requestId',r.id,'items',jsonb_array_length(inv->'items'),
   'documents',jsonb_array_length(inv->'documents'),'accountDeleted',false);
END $hand$;
REVOKE ALL ON FUNCTION mg_document_bridge.shared_handoff_inventory(uuid,uuid,uuid),
 mg_document_bridge.lock_handoff_tables(),mg_document_bridge.prepare_shared_handoff(uuid,uuid,uuid,uuid),
 mg_document_bridge.inspect_shared_handoff(uuid,uuid),mg_document_bridge.cancel_shared_handoff(uuid,uuid),
 mg_document_bridge.accept_shared_handoff(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_document_bridge.shared_handoff_inventory(uuid,uuid,uuid),
 mg_document_bridge.lock_handoff_tables(),mg_document_bridge.prepare_shared_handoff(uuid,uuid,uuid,uuid),
 mg_document_bridge.inspect_shared_handoff(uuid,uuid),mg_document_bridge.cancel_shared_handoff(uuid,uuid),
 mg_document_bridge.accept_shared_handoff(uuid,uuid) TO service_role;

NOTIFY pgrst,'reload schema';
