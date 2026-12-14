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
  IF p_actor IS NULL OR p_owner IS NULL THEN RETURN false; END IF;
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

NOTIFY pgrst,'reload schema';
