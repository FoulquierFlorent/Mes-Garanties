-- Lot A: minimal reversible item removal. TEST CANDIDATE ONLY.
-- Requires official 0000..0031. Not in the Drizzle journal. No automatic deployment.
-- Preserve the existing item, documents, warranty, repairs and maintenance.
-- Do not apply to a shared/release project without separate approval and client checks.
DO $guard$
BEGIN
  IF to_regclass('public.items') IS NULL OR to_regclass('public.household_members') IS NULL
     OR to_regprocedure('public.can_access_item(uuid,uuid)') IS NULL
     OR to_regnamespace('mg_item_removal') IS NOT NULL
     OR NOT has_table_privilege('authenticated','public.items','INSERT')
     OR NOT has_table_privilege('authenticated','public.items','UPDATE')
     OR NOT has_table_privilege('service_role','public.items','DELETE')
  THEN RAISE EXCEPTION 'Unexpected baseline for reversible removal'; END IF;
END $guard$;
ALTER TABLE public.items
 ADD COLUMN removed_at timestamptz,
 ADD COLUMN removal_revision integer NOT NULL DEFAULT 0 CHECK(removal_revision>=0);
-- Preserve all pre-existing writable columns, but keep the two new columns
-- exclusively server-owned. SELECT privileges and existing RLS are unchanged.
REVOKE INSERT,UPDATE,DELETE ON TABLE public.items FROM PUBLIC,anon,authenticated;
DO $grants$
DECLARE cols text;
BEGIN
 SELECT string_agg(quote_ident(attname),', ' ORDER BY attnum) INTO cols
 FROM pg_catalog.pg_attribute
 WHERE attrelid='public.items'::regclass AND attnum>0 AND NOT attisdropped
 AND attname NOT IN ('removed_at','removal_revision') AND attgenerated='';
 EXECUTE 'GRANT INSERT ('||cols||'), UPDATE ('||cols||') ON TABLE public.items TO authenticated';
 IF has_table_privilege('authenticated','public.items','DELETE')
   OR has_column_privilege('authenticated','public.items','removed_at','UPDATE')
   OR has_column_privilege('authenticated','public.items','removal_revision','UPDATE')
   OR has_column_privilege('authenticated','public.items','removed_at','INSERT')
   OR has_column_privilege('authenticated','public.items','removal_revision','INSERT')
   OR NOT has_table_privilege('service_role','public.items','DELETE')
 THEN RAISE EXCEPTION 'Unexpected item removal grants'; END IF;
END $grants$;
CREATE SCHEMA mg_item_removal;
REVOKE ALL ON SCHEMA mg_item_removal FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA mg_item_removal TO authenticated;
-- Only this narrowly privileged internal function sets the state.
-- Actor is derived from the verified JWT, never from a caller argument.
-- Match the existing 0031 deletion rights: personal owner/current household member.
-- Lock item and current membership before changing the state.
CREATE FUNCTION mg_item_removal.change_state(
 p_item uuid,p_owner uuid,p_household uuid,p_revision integer,p_remove boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid:=auth.uid(); i public.items%ROWTYPE; saved public.items%ROWTYPE;
BEGIN
 IF actor IS NULL OR p_item IS NULL OR p_owner IS NULL OR p_revision IS NULL
   OR p_revision<0 OR p_revision>=2147483647 OR p_remove IS NULL
   OR NOT public.can_access_item(p_item,actor) THEN RETURN NULL; END IF;
 SELECT * INTO i FROM public.items WHERE id=p_item FOR UPDATE;
 IF NOT FOUND OR i.user_id IS DISTINCT FROM p_owner
   OR i.household_id IS DISTINCT FROM p_household
   OR i.removal_revision<>p_revision
   OR (i.removed_at IS NOT NULL)=p_remove THEN RETURN NULL; END IF;
 IF i.household_id IS NULL THEN
   IF i.user_id<>actor THEN RETURN NULL; END IF;
 ELSE
   PERFORM 1 FROM public.household_members
   WHERE household_id=i.household_id AND user_id=actor FOR KEY SHARE;
   IF NOT FOUND THEN RETURN NULL; END IF;
 END IF;
 UPDATE public.items SET removed_at=CASE WHEN p_remove THEN clock_timestamp() ELSE NULL END,
   removal_revision=removal_revision+1
 WHERE id=i.id AND removal_revision=p_revision RETURNING * INTO saved;
 IF NOT FOUND OR saved.removal_revision<>p_revision+1 THEN RAISE EXCEPTION 'Unconfirmed removal state'; END IF;
 RETURN jsonb_build_object('id',saved.id,'revision',saved.removal_revision,'removedAt',saved.removed_at);
END $fn$;
REVOKE ALL ON FUNCTION mg_item_removal.change_state(uuid,uuid,uuid,integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mg_item_removal.change_state(uuid,uuid,uuid,integer,boolean) TO authenticated;
-- Public RPC wrapper is invoker, not definer. No service credentials in the client.
CREATE FUNCTION public.change_item_removal_state(
 p_item uuid,p_owner uuid,p_household uuid,p_revision integer,p_remove boolean
) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $wrapper$
 SELECT mg_item_removal.change_state(p_item,p_owner,p_household,p_revision,p_remove);
$wrapper$;
REVOKE ALL ON FUNCTION public.change_item_removal_state(uuid,uuid,uuid,integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.change_item_removal_state(uuid,uuid,uuid,integer,boolean) TO authenticated;
-- Existing account-erasure service_role privileges are retained.
-- No Storage policy or file operation is changed. Old clients can still read
-- removed rows, so release needs compatible readers; quota still counts kept rows.
