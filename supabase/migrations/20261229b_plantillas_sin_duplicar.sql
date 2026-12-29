-- Plantillas individuales (Herramientas, Materiales, Ropa, EPP): si el producto ya existe se actualiza, si no se crea.
-- p_rows: [{"name","category","quantity"?,"unit"?,"min_stock"?,"location"?,"description"?}]  Lo que viene vacío no se toca.
CREATE OR REPLACE FUNCTION public.import_template_items(p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r jsonb;
  v_name text;
  v_cat public.item_category;
  v_qty numeric;
  v_unit text; v_loc text; v_desc text; v_min int;
  v_item public.inventory_items%ROWTYPE;
  v_avail numeric;
  n_new int := 0; n_upd int := 0; n_same int := 0;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'bodeguero')) THEN
    RAISE EXCEPTION 'Solo administrador, secretaria o bodeguero pueden cargar plantillas';
  END IF;
  FOR r IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    v_name := regexp_replace(trim(coalesce(r->>'name', '')), '\s+', ' ', 'g');
    IF v_name = '' THEN CONTINUE; END IF;
    v_cat := (r->>'category')::public.item_category;
    v_qty := round((r->>'quantity')::numeric, 3);
    IF v_qty < 0 THEN RAISE EXCEPTION 'La cantidad de % no puede ser negativa', v_name; END IF;
    v_unit := nullif(trim(r->>'unit'), '');
    v_loc := nullif(trim(r->>'location'), '');
    v_desc := nullif(trim(r->>'description'), '');
    v_min := (r->>'min_stock')::numeric::int;

    SELECT * INTO v_item FROM public.inventory_items
     WHERE category = v_cat AND lower(regexp_replace(trim(name), '\s+', ' ', 'g')) = lower(v_name)
     ORDER BY created_at LIMIT 1 FOR UPDATE;

    IF NOT FOUND THEN
      INSERT INTO public.inventory_items (name, category, quantity, available_quantity, unit, min_stock, location, description, returnable)
      VALUES (v_name, v_cat, coalesce(v_qty, 0), coalesce(v_qty, 0), coalesce(v_unit, 'unidad'), coalesce(v_min, 1),
              coalesce(v_loc, ''), coalesce(v_desc, ''), v_cat::text = 'tool');
      n_new := n_new + 1;
      CONTINUE;
    END IF;

    v_avail := coalesce(v_qty, v_item.available_quantity);
    IF v_avail = v_item.available_quantity AND coalesce(v_unit, v_item.unit) = v_item.unit AND coalesce(v_min, v_item.min_stock) = v_item.min_stock
       AND coalesce(v_loc, v_item.location) = v_item.location AND coalesce(v_desc, v_item.description, '') = coalesce(v_item.description, '') THEN
      n_same := n_same + 1;
      CONTINUE;
    END IF;
    -- La cantidad de la plantilla es lo que hay en bodega; lo prestado se suma al total.
    UPDATE public.inventory_items
       SET available_quantity = v_avail,
           quantity = v_avail + greatest(v_item.quantity - v_item.available_quantity, 0),
           unit = coalesce(v_unit, unit), min_stock = coalesce(v_min, min_stock),
           location = coalesce(v_loc, location), description = coalesce(v_desc, description), updated_at = now()
     WHERE id = v_item.id;
    IF v_avail <> v_item.available_quantity THEN
      INSERT INTO public.stock_history (material_id, quantity_change, previous_quantity, new_quantity, change_type, changed_by, notes)
      VALUES (v_item.id, v_avail - v_item.available_quantity, v_item.available_quantity, v_avail, 'adjustment', auth.uid(), 'Carga de plantilla');
    END IF;
    n_upd := n_upd + 1;
  END LOOP;
  RETURN jsonb_build_object('created', n_new, 'updated', n_upd, 'unchanged', n_same);
END $$;
REVOKE ALL ON FUNCTION public.import_template_items(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.import_template_items(jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
