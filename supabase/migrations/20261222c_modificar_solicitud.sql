-- Permite corregir una solicitud mientras siga pendiente (la puede corregir quien la pidió, el jefe/secretaria o el bodeguero).
CREATE OR REPLACE FUNCTION public.edit_material_request(
  p_request_id uuid,
  p_items jsonb,
  p_notes text,
  p_needed_by date,
  p_expected_return date,
  p_task_number text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.material_requests%ROWTYPE;
  v_uid uuid := auth.uid();
  v_name text;
  it jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Debes iniciar sesión'; END IF;
  SELECT * INTO r FROM public.material_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La solicitud no existe'; END IF;
  IF r.status <> 'pending' THEN RAISE EXCEPTION 'Solo se puede modificar mientras está pendiente'; END IF;
  IF NOT (v_uid = r.requester_id OR public.has_role(v_uid, 'admin') OR public.has_role(v_uid, 'bodeguero')) THEN
    RAISE EXCEPTION 'No tienes permiso para modificar esta solicitud';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'La solicitud debe tener al menos un producto';
  END IF;

  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    IF COALESCE((it->>'quantity_requested')::numeric, 0) <= 0 THEN RAISE EXCEPTION 'La cantidad debe ser 1 o más'; END IF;
  END LOOP;

  UPDATE public.material_requests
     SET notes = NULLIF(btrim(COALESCE(p_notes, '')), ''),
         needed_by = p_needed_by,
         expected_return = p_expected_return,
         task_number = NULLIF(btrim(COALESCE(p_task_number, '')), '')
   WHERE id = p_request_id;

  DELETE FROM public.material_request_items WHERE request_id = p_request_id;
  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    INSERT INTO public.material_request_items (request_id, material_id, quantity_requested, notes)
    VALUES (p_request_id, (it->>'material_id')::uuid, (it->>'quantity_requested')::numeric, NULLIF(it->>'notes', ''));
  END LOOP;

  SELECT name INTO v_name FROM public.profiles WHERE user_id = v_uid;
  INSERT INTO public.notifications (recipient_role, title, message, description, notification_type, material_request_id, created_by)
  SELECT x.rol, 'Solicitud modificada',
         COALESCE(v_name, 'Alguien') || ' corrigió la solicitud N° ' || r.folio || ' (' || jsonb_array_length(p_items) || ' producto(s))',
         COALESCE(v_name, 'Alguien') || ' corrigió la solicitud N° ' || r.folio || ' (' || jsonb_array_length(p_items) || ' producto(s))',
         'material_request', p_request_id, v_uid
    FROM (VALUES ('admin'), ('bodeguero')) AS x(rol);
END $$;
REVOKE ALL ON FUNCTION public.edit_material_request(uuid, jsonb, text, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_material_request(uuid, jsonb, text, date, date, text) TO authenticated;
