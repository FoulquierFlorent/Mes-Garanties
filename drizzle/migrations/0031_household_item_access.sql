-- Household items follow current membership; standalone items follow their owner.
ALTER POLICY "read own or household" ON public.items
  USING (CASE WHEN household_id IS NULL THEN user_id = (select auth.uid())
              ELSE public.is_household_member(household_id, (select auth.uid())) END);
--> statement-breakpoint
ALTER POLICY "update own or household" ON public.items
  USING (CASE WHEN household_id IS NULL THEN user_id = (select auth.uid())
              ELSE public.is_household_member(household_id, (select auth.uid())) END)
  WITH CHECK (CASE WHEN household_id IS NULL THEN user_id = (select auth.uid())
              ELSE public.is_household_member(household_id, (select auth.uid())) END);
--> statement-breakpoint
ALTER POLICY "delete own or household" ON public.items
  USING (CASE WHEN household_id IS NULL THEN user_id = (select auth.uid())
              ELSE public.is_household_member(household_id, (select auth.uid())) END);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.can_access_item(_item uuid, _uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.items i
    WHERE i.id = _item
      AND CASE WHEN i.household_id IS NULL THEN i.user_id = _uid
               ELSE public.is_household_member(i.household_id, _uid) END
  )
$$;
