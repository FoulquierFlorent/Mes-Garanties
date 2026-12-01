CREATE TABLE public.free_inventory_pdf_usage (
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  month_start date NOT NULL,
  PRIMARY KEY (household_id, month_start)
);

ALTER TABLE public.free_inventory_pdf_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.free_inventory_pdf_usage FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.claim_free_inventory_pdf(_household_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  household public.households%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_household_member(_household_id, auth.uid()) THEN
    RAISE EXCEPTION 'household_membership_required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO household FROM public.households WHERE id = _household_id FOR UPDATE;
  IF NOT FOUND OR public.apple_effective_plan(household) IS DISTINCT FROM 'gratuit' THEN
    RAISE EXCEPTION 'free_plan_required' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.free_inventory_pdf_usage (household_id, month_start)
  VALUES (_household_id, date_trunc('month', timezone('Europe/Paris', statement_timestamp()))::date)
  ON CONFLICT DO NOTHING;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_free_inventory_pdf(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_free_inventory_pdf(uuid) TO authenticated;
