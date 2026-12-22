-- Cambio de herramientas por desgaste: la nueva queda a cargo del trabajador y no crea préstamo.
ALTER TABLE public.material_request_items ADD COLUMN IF NOT EXISTS is_exchange boolean NOT NULL DEFAULT false;
ALTER TABLE public.material_request_items ADD COLUMN IF NOT EXISTS old_tool_received boolean;

DROP FUNCTION IF EXISTS public.mark_request_picked_up(uuid);
CREATE OR REPLACE FUNCTION public.mark_request_picked_up(
  p_request_id UUID, p_items jsonb DEFAULT NULL, p_expected_return date DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.material_requests;
  it RECORD;
  v_name TEXT;
  v_tag TEXT;
  v_due TIMESTAMPTZ;
BEGIN
  SELECT * INTO r FROM public.material_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Solicitud no encontrada'; END IF;
  IF r.requester_id <> auth.uid() AND NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'bodeguero')) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  IF r.status <> 'approved' OR NOT COALESCE(r.ready_for_pickup, false) THEN
    RAISE EXCEPTION 'La solicitud no está lista para retiro';
  END IF;

  -- Bodega confirma o corrige qué es préstamo y qué es cambio
  IF public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'bodeguero') THEN
    IF p_items IS NOT NULL THEN
      UPDATE public.material_request_items mri
         SET is_exchange = COALESCE((x->>'is_exchange')::boolean, false),
             old_tool_received = CASE WHEN COALESCE((x->>'is_exchange')::boolean, false)
                                      THEN COALESCE((x->>'old_tool_received')::boolean, false) END
        FROM jsonb_array_elements(p_items) AS x
       WHERE mri.id = (x->>'id')::uuid AND mri.request_id = p_request_id;
    END IF;
    IF p_expected_return IS NOT NULL THEN
      UPDATE public.material_requests SET expected_return = p_expected_return WHERE id = p_request_id;
      r.expected_return := p_expected_return;
    END IF;
  END IF;

  v_tag := COALESCE(r.folio::text, left(p_request_id::text, 8));
  v_due := COALESCE((r.expected_return + time '23:59') AT TIME ZONE 'America/Santiago', now() + interval '7 days');

  SELECT name INTO v_name FROM public.profiles WHERE user_id = r.requester_id;

  FOR it IN
    SELECT ii.id AS item_id, COALESCE(mri.quantity_approved, mri.quantity_requested) AS qty
    FROM public.material_request_items mri
    JOIN public.inventory_items ii ON ii.id = mri.material_id
    WHERE mri.request_id = p_request_id
      AND (ii.category = 'tool' OR ii.returnable)
      AND NOT mri.is_exchange
      AND COALESCE(mri.quantity_approved, mri.quantity_requested) > 0
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.loans l WHERE l.item_id = it.item_id AND l.request_id = p_request_id) THEN
      INSERT INTO public.loans (item_id, quantity, borrowed_by, borrower_name, borrowed_at, expected_return, notes, created_by, request_id)
      VALUES (it.item_id, it.qty, r.requester_id::text, COALESCE(v_name, 'Sin nombre'), now(), v_due,
              'Préstamo de solicitud N° ' || v_tag, auth.uid(), p_request_id);
    END IF;
  END LOOP;

  UPDATE public.material_requests
     SET status = 'returned', picked_up_by = auth.uid(), picked_up_at = now()
   WHERE id = p_request_id;

  INSERT INTO public.notifications (recipient_role, title, message, description, notification_type, material_request_id, created_by)
  VALUES
    ('bodeguero', 'Materiales retirados', '', COALESCE(v_name,'Un usuario') || ' retiró los materiales de la solicitud N° ' || v_tag, 'material_request', p_request_id, auth.uid()),
    ('admin',     'Materiales retirados', '', COALESCE(v_name,'Un usuario') || ' retiró los materiales de la solicitud N° ' || v_tag, 'material_request', p_request_id, auth.uid());
END $$;
REVOKE ALL ON FUNCTION public.mark_request_picked_up(uuid, jsonb, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_request_picked_up(uuid, jsonb, date) TO authenticated;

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
    INSERT INTO public.material_request_items (request_id, material_id, quantity_requested, notes, is_exchange)
    VALUES (p_request_id, (it->>'material_id')::uuid, (it->>'quantity_requested')::numeric, NULLIF(it->>'notes', ''), COALESCE((it->>'is_exchange')::boolean, false));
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

CREATE OR REPLACE FUNCTION public.relbase_salidas(p_from timestamptz, p_to timestamptz)
RETURNS TABLE (item_id uuid, category text, subcategory text, product text, quantity numeric, unit text,
               moved_at timestamptz, source text, ref text, person text, task text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'bodeguero')) THEN
    RAISE EXCEPTION 'Solo administración o bodega generan la planilla';
  END IF;
  RETURN QUERY
  SELECT ii.id, ii.category::text, ii.subcategory, ii.name,
         COALESCE(mri.quantity_approved, mri.quantity_requested)::numeric, ii.unit,
         mr.picked_up_at, CASE WHEN mri.is_exchange THEN 'Cambio' ELSE 'Solicitud' END::text, '#' || mr.folio::text, p.name, mr.task_number
    FROM public.material_requests mr
    JOIN public.material_request_items mri ON mri.request_id = mr.id
    JOIN public.inventory_items ii ON ii.id = mri.material_id
    LEFT JOIN public.profiles p ON p.user_id = mr.requester_id
   WHERE mr.status = 'returned' AND mr.picked_up_at >= p_from AND mr.picked_up_at < p_to
     AND (mri.is_exchange OR NOT (ii.category = 'tool' OR ii.returnable))
     AND COALESCE(mri.quantity_approved, mri.quantity_requested) > 0
  UNION ALL
  SELECT ii.id, ii.category::text, ii.subcategory, ii.name,
         (l.quantity - COALESCE(l.returned_quantity, l.quantity))::numeric, ii.unit,
         l.returned_at, 'Préstamo'::text, COALESCE('#' || mr.folio::text, 'directo'), l.borrower_name, mr.task_number
    FROM public.loans l
    JOIN public.inventory_items ii ON ii.id = l.item_id
    LEFT JOIN public.material_requests mr ON mr.id = l.request_id
   WHERE l.returned_at >= p_from AND l.returned_at < p_to
     AND (l.quantity - COALESCE(l.returned_quantity, l.quantity)) > 0
  ORDER BY 8, 4;
END $$;
REVOKE ALL ON FUNCTION public.relbase_salidas(timestamptz, timestamptz) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.relbase_salidas(timestamptz, timestamptz) TO authenticated;

NOTIFY pgrst, 'reload schema';
