-- Cargas con "estanque lleno" para calcular bien el rendimiento
ALTER TABLE public.fuel_movements ADD COLUMN IF NOT EXISTS full_tank boolean NOT NULL DEFAULT true;

DROP FUNCTION IF EXISTS public.register_fuel(text, numeric, uuid, numeric, timestamptz, text);
DROP FUNCTION IF EXISTS public.deliver_fuel_request(uuid, numeric, numeric);

CREATE OR REPLACE FUNCTION public.register_fuel(
  p_kind text, p_liters numeric, p_vehicle_id uuid DEFAULT NULL, p_odometer numeric DEFAULT NULL,
  p_moved_at timestamptz DEFAULT now(), p_note text DEFAULT NULL, p_full boolean DEFAULT true)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
  v_plate text;
  v_name text;
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'bodeguero')) THEN
    RAISE EXCEPTION 'Solo bodega o administración registran petróleo';
  END IF;
  IF p_kind = 'carga' THEN
    IF p_vehicle_id IS NULL THEN RAISE EXCEPTION 'Elige el vehículo'; END IF;
    SELECT plate INTO v_plate FROM public.vehicles WHERE id = p_vehicle_id;
    IF v_plate IS NULL THEN RAISE EXCEPTION 'Vehículo no encontrado'; END IF;
  END IF;
  SELECT name INTO v_name FROM public.profiles WHERE user_id = auth.uid();

  INSERT INTO public.fuel_movements (kind, liters, vehicle_id, vehicle_label, odometer_km, moved_at, note, created_by, created_by_name, full_tank)
  VALUES (p_kind, p_liters, CASE WHEN p_kind = 'carga' THEN p_vehicle_id END, v_plate,
          CASE WHEN p_kind = 'carga' THEN p_odometer END, COALESCE(p_moved_at, now()), nullif(trim(p_note), ''), auth.uid(), v_name, COALESCE(p_full, true))
  RETURNING id INTO v_id;

  IF p_kind = 'carga' AND p_odometer IS NOT NULL THEN
    UPDATE public.vehicles SET current_km = p_odometer, updated_at = now()
     WHERE id = p_vehicle_id AND COALESCE(current_km, 0) < p_odometer;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.deliver_fuel_request(p_request_id uuid, p_liters numeric, p_odometer numeric DEFAULT NULL, p_full boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  fr public.fuel_requests; v_mov uuid; v_name text; v_odo numeric;
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'bodeguero')) THEN
    RAISE EXCEPTION 'Solo bodega o administración cargan petróleo';
  END IF;
  SELECT * INTO fr FROM public.fuel_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pedido no encontrado'; END IF;
  IF fr.status <> 'pending' THEN RAISE EXCEPTION 'Este pedido ya fue atendido'; END IF;
  IF p_liters IS NULL OR p_liters <= 0 THEN RAISE EXCEPTION 'Indica los litros cargados'; END IF;
  IF fr.vehicle_id IS NULL THEN RAISE EXCEPTION 'El vehículo ya no existe'; END IF;
  v_odo := COALESCE(p_odometer, fr.odometer_km);

  v_mov := public.register_fuel('carga', p_liters, fr.vehicle_id, v_odo, now(),
                                'Pedido N° ' || fr.folio || ' de ' || fr.requester_name, p_full);
  SELECT name INTO v_name FROM public.profiles WHERE user_id = auth.uid();

  UPDATE public.fuel_requests
     SET status = 'delivered', delivered_liters = p_liters, odometer_km = v_odo, movement_id = v_mov,
         handled_by = auth.uid(), handled_by_name = v_name, handled_at = now()
   WHERE id = p_request_id;

  INSERT INTO public.notifications (recipient_id, title, message, description, notification_type, fuel_request_id, created_by)
  VALUES (fr.requester_id, 'Petróleo cargado', '',
          'Se cargaron ' || p_liters::text || ' L a ' || fr.vehicle_label || ' (pedido N° ' || fr.folio || ').',
          'fuel', p_request_id, auth.uid());
END $$;

REVOKE ALL ON FUNCTION public.register_fuel(text, numeric, uuid, numeric, timestamptz, text, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.register_fuel(text, numeric, uuid, numeric, timestamptz, text, boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.deliver_fuel_request(uuid, numeric, numeric, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.deliver_fuel_request(uuid, numeric, numeric, boolean) TO authenticated;
