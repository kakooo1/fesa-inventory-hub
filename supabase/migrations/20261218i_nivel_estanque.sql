-- Nivel del estanque: permite fijar cuánto hay realmente (medición) y registra la diferencia como "ajuste"
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'public.fuel_movements'::regclass AND contype = 'c'
             AND (pg_get_constraintdef(oid) ILIKE '%ingreso%') LOOP
    EXECUTE format('ALTER TABLE public.fuel_movements DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.fuel_movements ADD COLUMN IF NOT EXISTS direction smallint;
ALTER TABLE public.fuel_movements ADD CONSTRAINT fuel_kind_check CHECK (kind IN ('ingreso','carga','ajuste'));
ALTER TABLE public.fuel_movements ADD CONSTRAINT fuel_carga_needs_vehicle
  CHECK (kind <> 'carga' OR vehicle_id IS NOT NULL OR vehicle_label IS NOT NULL);
ALTER TABLE public.fuel_movements ADD CONSTRAINT fuel_ajuste_direction
  CHECK (kind <> 'ajuste' OR direction IN (-1, 1));

CREATE OR REPLACE FUNCTION public.set_tank_level(
  p_level numeric, p_moved_at timestamptz DEFAULT now(), p_note text DEFAULT NULL)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_cur numeric;
  v_diff numeric;
  v_name text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'No autorizado'; END IF;
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'bodeguero')) THEN
    RAISE EXCEPTION 'Solo administrador o bodeguero ajustan el estanque';
  END IF;
  IF p_level IS NULL OR p_level < 0 THEN RAISE EXCEPTION 'Nivel inválido'; END IF;

  SELECT COALESCE(SUM(CASE kind WHEN 'ingreso' THEN liters WHEN 'carga' THEN -liters
                              ELSE COALESCE(direction, 1) * liters END), 0)
    INTO v_cur FROM public.fuel_movements;
  v_diff := p_level - v_cur;
  IF v_diff = 0 THEN RETURN v_cur; END IF;

  SELECT name INTO v_name FROM public.profiles WHERE user_id = auth.uid();
  INSERT INTO public.fuel_movements (kind, liters, direction, moved_at, note, created_by, created_by_name)
  VALUES ('ajuste', abs(v_diff), CASE WHEN v_diff > 0 THEN 1 ELSE -1 END,
          COALESCE(p_moved_at, now()), COALESCE(nullif(trim(p_note), ''), 'Medición del estanque'), auth.uid(), v_name);
  RETURN p_level;
END $$;
REVOKE ALL ON FUNCTION public.set_tank_level(numeric, timestamptz, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_tank_level(numeric, timestamptz, text) TO authenticated;
