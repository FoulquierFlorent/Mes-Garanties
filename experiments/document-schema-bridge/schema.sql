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
  IF NOT FOUND OR i.household_id IS DISTINCT FROM p_household THEN RETURN false; END IF;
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

NOTIFY pgrst,'reload schema';
