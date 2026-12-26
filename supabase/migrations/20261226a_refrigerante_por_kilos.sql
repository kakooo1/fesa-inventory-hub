-- Refrigerante por kilos: la bombona se pesa al salir y al volver; lo usado es la diferencia.
CREATE OR REPLACE FUNCTION public.is_refrigerant(p_name text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(p_name, '') ~* '^\s*refrigerante\M'
$$;

-- Las cantidades aceptan decimales (2,5 kg)
ALTER TABLE public.material_request_items ALTER COLUMN quantity_requested TYPE numeric(12,3);
ALTER TABLE public.material_request_items ALTER COLUMN quantity_approved TYPE numeric(12,3);
ALTER TABLE public.material_request_items ADD COLUMN IF NOT EXISTS weight_out numeric(8,3) CHECK (weight_out > 0 AND weight_out <= 500);
ALTER TABLE public.material_request_items ADD COLUMN IF NOT EXISTS weight_in numeric(8,3) CHECK (weight_in >= 0);
ALTER TABLE public.material_request_items ADD COLUMN IF NOT EXISTS used_kg numeric(8,3) CHECK (used_kg >= 0);
ALTER TABLE public.material_request_items ADD COLUMN IF NOT EXISTS weighed_at timestamptz;
ALTER TABLE public.material_request_items ADD COLUMN IF NOT EXISTS weighed_by_name text;

-- Todo refrigerante, actual o futuro, se mide en kg
CREATE OR REPLACE FUNCTION public.refrigerant_unit() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF public.is_refrigerant(NEW.name) THEN NEW.unit := 'kg'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS refrigerant_unit ON public.inventory_items;
CREATE TRIGGER refrigerant_unit BEFORE INSERT OR UPDATE OF name, unit ON public.inventory_items
  FOR EACH ROW EXECUTE FUNCTION public.refrigerant_unit();
UPDATE public.inventory_items SET unit = 'kg' WHERE public.is_refrigerant(name) AND unit IS DISTINCT FROM 'kg';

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
    -- Refrigerante: peso de la bombona al salir
    IF p_items IS NOT NULL THEN
      UPDATE public.material_request_items mri
         SET weight_out = round((x->>'weight_out')::numeric, 3)
        FROM jsonb_array_elements(p_items) AS x
       WHERE mri.id = (x->>'id')::uuid AND mri.request_id = p_request_id AND x->>'weight_out' IS NOT NULL;
    END IF;
    IF p_expected_return IS NOT NULL THEN
      UPDATE public.material_requests SET expected_return = p_expected_return WHERE id = p_request_id;
      r.expected_return := p_expected_return;
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM public.material_request_items mri JOIN public.inventory_items ii ON ii.id = mri.material_id
              WHERE mri.request_id = p_request_id AND public.is_refrigerant(ii.name) AND mri.weight_out IS NULL
                AND COALESCE(mri.quantity_approved, mri.quantity_requested) > 0) THEN
    RAISE EXCEPTION 'Falta pesar la bombona de refrigerante. Si no ves dónde anotar el peso, recarga la página. La entrega la registra bodega.';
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

-- Bodega pesa la bombona cuando vuelve. Si no vuelve, anota directo los kilos usados.
-- Al aprobar se descontaron los kilos pedidos: aquí el stock se ajusta a lo que se usó de verdad.
CREATE OR REPLACE FUNCTION public.weigh_refrigerant(p_item_id uuid, p_weight_in numeric DEFAULT NULL, p_used numeric DEFAULT NULL)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  it RECORD;
  v_used numeric;
  v_prev numeric;
  v_new numeric;
  v_name text;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'bodeguero')) THEN
    RAISE EXCEPTION 'Solo bodega puede pesar la bombona';
  END IF;
  SELECT i.id, i.material_id, i.weight_out, i.used_kg, COALESCE(i.quantity_approved, i.quantity_requested) AS reserved,
         ii.name, r.id AS request_id, r.folio, r.requester_id, r.status
    INTO it
    FROM public.material_request_items i
    JOIN public.material_requests r ON r.id = i.request_id
    JOIN public.inventory_items ii ON ii.id = i.material_id
   WHERE i.id = p_item_id FOR UPDATE OF i;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró ese refrigerante'; END IF;
  IF it.status <> 'returned' OR it.weight_out IS NULL THEN RAISE EXCEPTION 'Esa bombona todavía no se ha entregado'; END IF;
  IF it.used_kg IS NOT NULL THEN RAISE EXCEPTION 'Esa bombona ya se pesó de vuelta'; END IF;
  IF (p_weight_in IS NULL) = (p_used IS NULL) THEN RAISE EXCEPTION 'Anota el peso de vuelta o los kilos usados'; END IF;
  v_used := round(COALESCE(p_used, it.weight_out - p_weight_in), 3);
  IF p_weight_in < 0 OR v_used < 0 THEN RAISE EXCEPTION 'La bombona no puede volver con más peso del que salió (% kg)', trim_scale(it.weight_out); END IF;
  IF v_used > it.weight_out THEN RAISE EXCEPTION 'No se puede usar más de lo que pesaba la bombona (% kg)', trim_scale(it.weight_out); END IF;

  SELECT name INTO v_name FROM public.profiles WHERE user_id = auth.uid();
  UPDATE public.material_request_items
     SET weight_in = round(p_weight_in, 3), used_kg = v_used, weighed_at = now(), weighed_by_name = v_name
   WHERE id = it.id;

  IF v_used <> it.reserved THEN
    SELECT available_quantity INTO v_prev FROM public.inventory_items WHERE id = it.material_id FOR UPDATE;
    v_new := GREATEST(v_prev + it.reserved - v_used, 0);
    UPDATE public.inventory_items SET available_quantity = v_new, quantity = GREATEST(quantity, v_new) WHERE id = it.material_id;
    INSERT INTO public.stock_history (material_id, quantity_change, previous_quantity, new_quantity, change_type, changed_by, notes)
    VALUES (it.material_id, v_new - v_prev, v_prev, v_new, 'adjustment', auth.uid(),
            'Bombona pesada, solicitud N° ' || it.folio || ': pidió ' || trim_scale(it.reserved) || ' kg, usó ' || trim_scale(v_used) || ' kg');
  END IF;

  IF it.requester_id <> auth.uid() THEN
    INSERT INTO public.notifications (recipient_id, title, message, description, notification_type, material_request_id, created_by)
    VALUES (it.requester_id, 'Bodega pesó tu bombona', '', 'Solicitud N° ' || it.folio || ': usaste ' || replace(trim_scale(v_used)::text, '.', ',') || ' kg de ' || it.name || '.',
            'material_request', it.request_id, auth.uid());
  END IF;
  RETURN v_used;
END $$;
REVOKE ALL ON FUNCTION public.weigh_refrigerant(uuid, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.weigh_refrigerant(uuid, numeric, numeric) TO authenticated;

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
    SELECT i.id, i.material_id, i.weight_out, COALESCE(i.quantity_approved, i.quantity_requested)::numeric AS qty, ii.name, ii.unit
      INTO it
      FROM public.material_request_items i JOIN public.inventory_items ii ON ii.id = i.material_id
     WHERE i.id = (x->>'id')::uuid AND i.request_id = p_request_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Ese producto no es de esta solicitud'; END IF;
    IF it.weight_out IS NOT NULL THEN RAISE EXCEPTION '% se devuelve pesando la bombona', it.name; END IF;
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
     AND mri.weight_out IS NULL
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
  UNION ALL
  -- Refrigerante: lo que se usó de verdad, cuando se pesó la bombona de vuelta
  SELECT ii.id, ii.category::text, ii.subcategory, ii.name,
         mri.used_kg, ii.unit, mri.weighed_at, 'Refrigerante'::text, '#' || mr.folio::text, p.name, mr.task_number
    FROM public.material_request_items mri
    JOIN public.material_requests mr ON mr.id = mri.request_id
    JOIN public.inventory_items ii ON ii.id = mri.material_id
    LEFT JOIN public.profiles p ON p.user_id = mr.requester_id
   WHERE mri.used_kg > 0 AND mri.weighed_at >= p_from AND mri.weighed_at < p_to
  ORDER BY 7, 4;
END $$;
REVOKE ALL ON FUNCTION public.relbase_salidas(timestamptz, timestamptz) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.relbase_salidas(timestamptz, timestamptz) TO authenticated;
NOTIFY pgrst, 'reload schema';
