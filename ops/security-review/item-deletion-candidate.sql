-- Review candidate only: do not deploy before integration tests.
BEGIN;
CREATE OR REPLACE FUNCTION public.can_delete_owned_item(_item uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
 SELECT EXISTS (SELECT 1 FROM public.items i
 WHERE i.id = _item AND i.user_id = auth.uid()
 AND (i.household_id IS NULL OR public.is_household_member(i.household_id, auth.uid())))
$$;
REVOKE ALL ON FUNCTION public.can_delete_owned_item(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_delete_owned_item(uuid) TO authenticated;
ALTER POLICY "delete own or household" ON public.items
 USING (user_id = auth.uid() AND (household_id IS NULL OR public.is_household_member(household_id, auth.uid())));
ALTER POLICY "receipts delete" ON storage.objects
 USING (bucket_id = 'receipts' AND public.can_delete_owned_item(public.safe_uuid((storage.foldername(name))[1])));
ALTER POLICY "item photos delete" ON storage.objects
 USING (bucket_id = 'item-photos' AND public.can_delete_owned_item(public.safe_uuid((storage.foldername(name))[1])));
COMMIT;
-- Review all other permissive policies and item attribution permissions before deployment.
-- Owner-initiated individual file removal remains possible by design.
