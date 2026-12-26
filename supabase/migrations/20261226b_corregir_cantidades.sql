-- Corregir la cantidad real de una solicitud aprobada o ya entregada. El stock se ajusta solo y queda registro.
CREATE TABLE IF NOT EXISTS public.quantity_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.material_requests(id) ON DELETE CASCADE,
  request_item_id uuid NOT NULL REFERENCES public.material_request_items(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.inventory_items(id) ON DELETE CASCADE,
  old_used numeric(12,3) NOT NULL,
  new_used numeric(12,3) NOT NULL CHECK (new_used >= 0),
  after_delivery boolean NOT NULL,
  reason text,
  corrected_by uuid,
  corrected_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quantity_corrections_request_idx ON public.quantity_corrections (request_id);
CREATE INDEX IF NOT EXISTS quantity_corrections_item_idx ON public.quantity_corrections (request_item_id);
ALTER TABLE public.quantity_corrections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.quantity_corrections FROM anon, authenticated;
GRANT SELECT ON public.quantity_corrections TO authenticated;
DROP POLICY IF EXISTS "Correcciones: propias o bodega" ON public.quantity_corrections;
CREATE POLICY "Correcciones: propias o bodega" ON public.quantity_corrections FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'bodeguero')
         OR EXISTS (SELECT 1 FROM public.material_requests r WHERE r.id = request_id AND r.requester_id = auth.uid()));

-- p_items: [{id, quantity}] donde quantity es lo que se ocupó de verdad (o lo que se va a entregar, si aún no se entrega)
CREATE OR REPLACE FUNCTION public.correct_request_quantities(p_request_id uuid, p_items jsonb, p_reason text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  r public.material_requests%ROWTYPE;
  x jsonb;
  it RECORD;
  ln RECORD;
  v_has_loan boolean;
  v_after boolean;
  v_new numeric;
  v_old numeric;
  v_back numeric;
  v_prev numeric;
  v_stock numeric;
  v_name text;
  v_list text := '';
  n int := 0;
BEGIN
  IF v_uid IS NULL OR NOT (public.has_role(v_uid, 'admin') OR public.has_role(v_uid, 'bodeguero')) THEN
    RAISE EXCEPTION 'Solo bodega o administración pueden corregir cantidades';
  END IF;
  SELECT * INTO r FROM public.material_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La solicitud no existe'; END IF;
  IF r.status NOT IN ('approved', 'returned') THEN RAISE EXCEPTION 'Solo se corrigen solicitudes aprobadas o entregadas'; END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN RAISE EXCEPTION 'Faltan los productos'; END IF;
  v_after := r.status = 'returned';
  SELECT name INTO v_name FROM public.profiles WHERE user_id = v_uid;

  FOR x IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_new := round((x->>'quantity')::numeric, 3);
    IF v_new IS NULL OR v_new < 0 THEN RAISE EXCEPTION 'La cantidad debe ser 0 o más'; END IF;
    SELECT i.id, i.material_id, i.weight_out, i.weight_in, i.used_kg, COALESCE(i.quantity_approved, i.quantity_requested)::numeric AS qty, ii.name, ii.unit
      INTO it
      FROM public.material_request_items i JOIN public.inventory_items ii ON ii.id = i.material_id
     WHERE i.id = (x->>'id')::uuid AND i.request_id = p_request_id FOR UPDATE OF i;
    IF NOT FOUND THEN RAISE EXCEPTION 'Ese producto no es de esta solicitud'; END IF;

    SELECT * INTO ln FROM public.loans l WHERE l.request_id = p_request_id AND l.item_id = it.material_id LIMIT 1 FOR UPDATE;
    v_has_loan := FOUND;

    IF v_has_loan THEN
      IF ln.returned_at IS NULL THEN RAISE EXCEPTION '% está prestado: se corrige al marcarlo devuelto', it.name; END IF;
      v_old := ln.quantity - COALESCE(ln.returned_quantity, ln.quantity);
      IF v_new > ln.quantity THEN RAISE EXCEPTION 'De % se prestaron %: no puede ser más', it.name, trim_scale(ln.quantity::numeric); END IF;
      IF v_new = v_old THEN CONTINUE; END IF;
      UPDATE public.loans SET returned_quantity = ln.quantity - v_new WHERE id = ln.id;
    ELSIF it.weight_out IS NOT NULL THEN
      IF it.used_kg IS NULL THEN RAISE EXCEPTION '%: primero pesa la bombona de vuelta', it.name; END IF;
      v_old := it.used_kg;
      IF v_new > it.weight_out THEN RAISE EXCEPTION '%: la bombona salió con % kg, no se pudo usar más que eso', it.name, trim_scale(it.weight_out); END IF;
      IF v_new = v_old THEN CONTINUE; END IF;
      UPDATE public.material_request_items
         SET used_kg = v_new, weight_in = CASE WHEN weight_in IS NOT NULL THEN weight_out - v_new END
       WHERE id = it.id;
    ELSE
      v_back := COALESCE((SELECT sum(m.received) FROM public.material_returns m WHERE m.request_item_id = it.id AND m.status = 'received'), 0);
      v_old := it.qty - v_back;
      IF v_new = v_old THEN CONTINUE; END IF;
      UPDATE public.material_request_items SET quantity_approved = v_new + v_back WHERE id = it.id;
    END IF;

    SELECT available_quantity INTO v_prev FROM public.inventory_items WHERE id = it.material_id FOR UPDATE;
    v_stock := v_prev + v_old - v_new;
    IF v_stock < 0 AND NOT v_after THEN
      RAISE EXCEPTION 'No alcanza el stock de %: quedan %', it.name, trim_scale(v_prev);
    END IF;
    v_stock := GREATEST(v_stock, 0);  -- ya se ocupó: el stock no puede quedar bajo cero
    UPDATE public.inventory_items SET available_quantity = v_stock, quantity = GREATEST(quantity, v_stock) WHERE id = it.material_id;

    INSERT INTO public.quantity_corrections (request_id, request_item_id, item_id, old_used, new_used, after_delivery, reason, corrected_by, corrected_by_name)
    VALUES (p_request_id, it.id, it.material_id, v_old, v_new, v_after, NULLIF(btrim(p_reason), ''), v_uid, v_name);
    INSERT INTO public.stock_history (material_id, quantity_change, previous_quantity, new_quantity, change_type, changed_by, notes)
    VALUES (it.material_id, v_stock - v_prev, v_prev, v_stock, 'adjustment', v_uid,
            'Corrección solicitud N° ' || r.folio || ': de ' || trim_scale(v_old) || ' a ' || trim_scale(v_new) || COALESCE('. ' || NULLIF(btrim(p_reason), ''), ''));
    n := n + 1;
    v_list := v_list || CASE WHEN v_list = '' THEN '' ELSE ', ' END || it.name || ' de ' || replace(trim_scale(v_old)::text, '.', ',') || ' a ' || replace(trim_scale(v_new)::text, '.', ',');
  END LOOP;

  IF n > 0 THEN
    IF r.requester_id <> v_uid THEN
      INSERT INTO public.notifications (recipient_id, title, message, description, notification_type, material_request_id, created_by)
      VALUES (r.requester_id, 'Corrigieron tu solicitud N° ' || r.folio, '', COALESCE(v_name, 'Bodega') || ' corrigió: ' || v_list || '.', 'material_request', p_request_id, v_uid);
    END IF;
    IF NOT public.has_role(v_uid, 'admin') THEN
      INSERT INTO public.notifications (recipient_role, title, message, description, notification_type, material_request_id, created_by)
      VALUES ('admin', 'Cantidad corregida en solicitud N° ' || r.folio, '', COALESCE(v_name, 'Bodega') || ' corrigió: ' || v_list || COALESCE('. Motivo: ' || NULLIF(btrim(p_reason), ''), '') || '.', 'material_request', p_request_id, v_uid);
    END IF;
  END IF;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.correct_request_quantities(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_request_quantities(uuid, jsonb, text) TO authenticated;

-- Planilla de Relbase: cada salida con su cantidad original, y las correcciones aparte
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
         COALESCE(mri.quantity_approved, mri.quantity_requested)::numeric - k.d, ii.unit,
         mr.picked_up_at, CASE WHEN mri.is_exchange THEN 'Cambio' ELSE 'Solicitud' END::text, '#' || mr.folio::text, p.name, mr.task_number
    FROM public.material_requests mr
    JOIN public.material_request_items mri ON mri.request_id = mr.id
    JOIN public.inventory_items ii ON ii.id = mri.material_id
    LEFT JOIN public.profiles p ON p.user_id = mr.requester_id
    LEFT JOIN LATERAL (SELECT COALESCE(sum(c.new_used - c.old_used), 0) AS d FROM public.quantity_corrections c WHERE c.after_delivery AND c.request_item_id = mri.id) k ON true
   WHERE mr.status = 'returned' AND mr.picked_up_at >= p_from AND mr.picked_up_at < p_to
     AND (mri.is_exchange OR NOT (ii.category = 'tool' OR ii.returnable))
     AND COALESCE(mri.quantity_approved, mri.quantity_requested) - k.d > 0
     AND mri.weight_out IS NULL
  UNION ALL
  SELECT ii.id, ii.category::text, ii.subcategory, ii.name,
         (l.quantity - COALESCE(l.returned_quantity, l.quantity))::numeric - k.d, ii.unit,
         l.returned_at, 'Préstamo'::text, COALESCE('#' || mr.folio::text, 'directo'), l.borrower_name, mr.task_number
    FROM public.loans l
    JOIN public.inventory_items ii ON ii.id = l.item_id
    LEFT JOIN public.material_requests mr ON mr.id = l.request_id
    LEFT JOIN LATERAL (SELECT COALESCE(sum(c.new_used - c.old_used), 0) AS d FROM public.quantity_corrections c WHERE c.after_delivery AND c.request_id = l.request_id AND c.item_id = l.item_id) k ON true
   WHERE l.returned_at >= p_from AND l.returned_at < p_to
     AND (l.quantity - COALESCE(l.returned_quantity, l.quantity)) - k.d > 0
  UNION ALL
  SELECT ii.id, ii.category::text, ii.subcategory, ii.name,
         -s.received, ii.unit, s.received_at, 'Sobrante'::text, '#' || mr.folio::text, p.name, mr.task_number
    FROM public.material_returns s
    JOIN public.material_requests mr ON mr.id = s.request_id
    JOIN public.inventory_items ii ON ii.id = s.item_id
    LEFT JOIN public.profiles p ON p.user_id = mr.requester_id
   WHERE s.status = 'received' AND s.received_at >= p_from AND s.received_at < p_to
  UNION ALL
  -- Refrigerante: lo que se usó de verdad, cuando se pesó la bombona de vuelta
  SELECT ii.id, ii.category::text, ii.subcategory, ii.name,
         mri.used_kg - k.d, ii.unit, mri.weighed_at, 'Refrigerante'::text, '#' || mr.folio::text, p.name, mr.task_number
    FROM public.material_request_items mri
    JOIN public.material_requests mr ON mr.id = mri.request_id
    JOIN public.inventory_items ii ON ii.id = mri.material_id
    LEFT JOIN public.profiles p ON p.user_id = mr.requester_id
    LEFT JOIN LATERAL (SELECT COALESCE(sum(c.new_used - c.old_used), 0) AS d FROM public.quantity_corrections c WHERE c.after_delivery AND c.request_item_id = mri.id) k ON true
   WHERE mri.used_kg - k.d > 0 AND mri.weighed_at >= p_from AND mri.weighed_at < p_to
  UNION ALL
  -- Correcciones hechas después de entregar: la diferencia, con la fecha en que se corrigió
  SELECT ii.id, ii.category::text, ii.subcategory, ii.name,
         c.new_used - c.old_used, ii.unit, c.created_at, 'Corrección'::text, '#' || mr.folio::text, p.name, mr.task_number
    FROM public.quantity_corrections c
    JOIN public.material_requests mr ON mr.id = c.request_id
    JOIN public.inventory_items ii ON ii.id = c.item_id
    LEFT JOIN public.profiles p ON p.user_id = mr.requester_id
   WHERE c.after_delivery AND c.created_at >= p_from AND c.created_at < p_to
  ORDER BY 7, 4;
END $$;
REVOKE ALL ON FUNCTION public.relbase_salidas(timestamptz, timestamptz) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.relbase_salidas(timestamptz, timestamptz) TO authenticated;
NOTIFY pgrst, 'reload schema';
