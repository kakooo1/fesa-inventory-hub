-- 1) Vacaciones: la cuenta se renueva en cada aniversario de ingreso y no se acumula.
--    El ajuste manual vale solo para el año laboral en que se anotó.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS vacation_adjustment_set_on date;

CREATE OR REPLACE FUNCTION public.protect_profile_admin_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_super_admin(auth.uid()) THEN
    NEW.username := OLD.username;
    NEW.active := OLD.active;
    IF NOT public.has_role(auth.uid(), 'admin') THEN
      NEW.hire_date := OLD.hire_date;
      NEW.vacation_days_per_year := OLD.vacation_days_per_year;
      NEW.vacation_adjustment := OLD.vacation_adjustment;
      NEW.vacation_adjustment_set_on := OLD.vacation_adjustment_set_on;
    END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.set_worker_data(
  p_user_id uuid, p_rut text, p_hire_date date, p_per_year numeric, p_adjustment numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Solo administrador o secretaria';
  END IF;
  UPDATE public.profiles
     SET rut = nullif(trim(p_rut), ''), hire_date = p_hire_date,
         vacation_days_per_year = COALESCE(p_per_year, 15), vacation_adjustment = COALESCE(p_adjustment, 0),
         vacation_adjustment_set_on = CASE WHEN COALESCE(p_adjustment, 0) <> 0 THEN (now() AT TIME ZONE 'America/Santiago')::date END
   WHERE user_id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Trabajador no encontrado'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_worker_data(uuid, text, date, numeric, numeric) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_worker_data(uuid, text, date, numeric, numeric) TO authenticated;

-- 2) Petróleo: los técnicos y supervisores piden de palabra; ya no se crean pedidos en la página.
DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname = 'request_fuel' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM public, anon, authenticated', f);
  END LOOP;
END $$;
NOTIFY pgrst, 'reload schema';
