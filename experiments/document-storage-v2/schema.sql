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
NOTIFY pgrst, 'reload schema';
