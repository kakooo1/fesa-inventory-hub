-- Devolver sobrante: material que se entregó en una solicitud y no se ocupó.
-- El trabajador avisa (pending) y bodega cuenta y confirma (received). El stock sube solo al confirmar.
CREATE TABLE IF NOT EXISTS public.material_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.material_requests(id) ON DELETE CASCADE,
  request_item_id uuid NOT NULL REFERENCES public.material_request_items(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.inventory_items(id) ON DELETE CASCADE,
  declared numeric(12,3) CHECK (declared > 0),
  received numeric(12,3) CHECK (received >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'received', 'rejected')),
  note text,
  declared_by uuid,
  declared_by_name text,
  received_by uuid,
  received_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  received_at timestamptz
);
CREATE INDEX IF NOT EXISTS material_returns_request_idx ON public.material_returns (request_id);
CREATE UNIQUE INDEX IF NOT EXISTS material_returns_one_pending ON public.material_returns (request_item_id) WHERE status = 'pending';

ALTER TABLE public.material_returns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.material_returns FROM anon, authenticated;
GRANT SELECT ON public.material_returns TO authenticated;
DROP POLICY IF EXISTS "Sobrantes: propios o bodega" ON public.material_returns;
CREATE POLICY "Sobrantes: propios o bodega" ON public.material_returns FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'bodeguero')
         OR EXISTS (SELECT 1 FROM public.material_requests r WHERE r.id = request_id AND r.requester_id = auth.uid()));
-- Altas y cambios solo por la función de abajo

-- p_receive = false: el trabajador avisa. p_receive = true: bodega recibe y sube el stock.
CREATE OR REPLACE FUNCTION public.return_surplus(p_request_id uuid, p_items jsonb, p_receive boolean, p_note text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_staff boolean;
  r public.material_requests%ROWTYPE;
  x jsonb;
  it RECORD;
  q numeric;
  v_max numeric;
  v_pend uuid;
  v_prev numeric;
  v_name text;
  v_list text := '';
  n int := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Debes iniciar sesión'; END IF;
  v_staff := public.has_role(v_uid, 'admin') OR public.has_role(v_uid, 'bodeguero');
  SELECT * INTO r FROM public.material_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La solicitud no existe'; END IF;
  IF p_receive AND NOT v_staff THEN RAISE EXCEPTION 'Solo bodega puede recibir sobrantes'; END IF;
  IF NOT v_staff AND r.requester_id <> v_uid THEN RAISE EXCEPTION 'No autorizado'; END IF;
  IF r.status <> 'returned' THEN RAISE EXCEPTION 'La solicitud todavía no se ha entregado'; END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN RAISE EXCEPTION 'Faltan los productos'; END IF;
  SELECT name INTO v_name FROM public.profiles WHERE user_id = v_uid;

  FOR x IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    q := COALESCE((x->>'quantity')::numeric, 0);
    IF q < 0 THEN RAISE EXCEPTION 'La cantidad no puede ser negativa'; END IF;
    SELECT i.id, i.material_id, COALESCE(i.quantity_approved, i.quantity_requested)::numeric AS qty, ii.name, ii.unit
      INTO it
      FROM public.material_request_items i JOIN public.inventory_items ii ON ii.id = i.material_id
     WHERE i.id = (x->>'id')::uuid AND i.request_id = p_request_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Ese producto no es de esta solicitud'; END IF;
    IF EXISTS (SELECT 1 FROM public.loans l WHERE l.request_id = p_request_id AND l.item_id = it.material_id) THEN
      RAISE EXCEPTION '% es un préstamo: se devuelve en "Para devolver"', it.name;
    END IF;

    SELECT id INTO v_pend FROM public.material_returns WHERE request_item_id = it.id AND status = 'pending';
    v_max := it.qty - COALESCE((SELECT sum(received) FROM public.material_returns WHERE request_item_id = it.id AND status = 'received'), 0);
    IF q > v_max THEN RAISE EXCEPTION 'De % se pueden devolver como máximo %', it.name, trim_scale(v_max); END IF;

    IF NOT p_receive THEN
      IF q = 0 THEN
        DELETE FROM public.material_returns WHERE id = v_pend;
      ELSIF v_pend IS NOT NULL THEN
        UPDATE public.material_returns SET declared = q, note = NULLIF(btrim(p_note), ''), declared_by = v_uid, declared_by_name = v_name, created_at = now() WHERE id = v_pend;
      ELSE
        INSERT INTO public.material_returns (request_id, request_item_id, item_id, declared, note, declared_by, declared_by_name)
        VALUES (p_request_id, it.id, it.material_id, q, NULLIF(btrim(p_note), ''), v_uid, v_name);
      END IF;
    ELSE
      IF v_pend IS NOT NULL THEN
        UPDATE public.material_returns
           SET received = q, status = CASE WHEN q > 0 THEN 'received' ELSE 'rejected' END,
               note = COALESCE(NULLIF(btrim(p_note), ''), note), received_by = v_uid, received_by_name = v_name, received_at = now()
         WHERE id = v_pend;
      ELSIF q > 0 THEN
        INSERT INTO public.material_returns (request_id, request_item_id, item_id, received, status, note, received_by, received_by_name, received_at)
        VALUES (p_request_id, it.id, it.material_id, q, 'received', NULLIF(btrim(p_note), ''), v_uid, v_name, now());
      END IF;
      IF q > 0 THEN
        SELECT available_quantity INTO v_prev FROM public.inventory_items WHERE id = it.material_id FOR UPDATE;
        UPDATE public.inventory_items
           SET available_quantity = v_prev + q, quantity = GREATEST(quantity, v_prev + q)
         WHERE id = it.material_id;
        INSERT INTO public.stock_history (material_id, quantity_change, previous_quantity, new_quantity, change_type, changed_by, notes)
        VALUES (it.material_id, q, v_prev, v_prev + q, 'adjustment', v_uid, 'Sobrante devuelto de la solicitud N° ' || r.folio);
      END IF;
    END IF;
    IF q > 0 THEN
      n := n + 1;
      v_list := v_list || CASE WHEN v_list = '' THEN '' ELSE ', ' END || trim_scale(q) || ' ' || COALESCE(it.unit, '') || ' de ' || it.name;
    END IF;
  END LOOP;

  IF n > 0 AND NOT p_receive THEN
    INSERT INTO public.notifications (recipient_role, title, message, description, notification_type, material_request_id, created_by)
    VALUES ('bodeguero', 'Sobrante por recibir', '', COALESCE(v_name, 'Alguien') || ' va a devolver de la solicitud N° ' || r.folio || ': ' || v_list, 'material_request', p_request_id, v_uid);
  ELSIF n > 0 AND r.requester_id <> v_uid THEN
    INSERT INTO public.notifications (recipient_id, title, message, description, notification_type, material_request_id, created_by)
    VALUES (r.requester_id, 'Bodega recibió tu sobrante', '', 'Solicitud N° ' || r.folio || ': ' || v_list, 'material_request', p_request_id, v_uid);
  END IF;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.return_surplus(uuid, jsonb, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.return_surplus(uuid, jsonb, boolean, text) TO authenticated;

-- Planilla de Relbase: los sobrantes salen en negativo, con la fecha en que volvieron.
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
  UNION ALL
  SELECT ii.id, ii.category::text, ii.subcategory, ii.name,
         -s.received, ii.unit, s.received_at, 'Sobrante'::text, '#' || mr.folio::text, p.name, mr.task_number
    FROM public.material_returns s
    JOIN public.material_requests mr ON mr.id = s.request_id
    JOIN public.inventory_items ii ON ii.id = s.item_id
    LEFT JOIN public.profiles p ON p.user_id = mr.requester_id
   WHERE s.status = 'received' AND s.received_at >= p_from AND s.received_at < p_to
  ORDER BY 7, 4;
END $$;
REVOKE ALL ON FUNCTION public.relbase_salidas(timestamptz, timestamptz) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.relbase_salidas(timestamptz, timestamptz) TO authenticated;
NOTIFY pgrst, 'reload schema';
