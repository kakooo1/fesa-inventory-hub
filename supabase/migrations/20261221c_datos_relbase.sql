-- Guarda los datos de Relbase que este sistema no maneja (código, ubicación, tipo, estado, código de barra, costos)
-- para poder armar planillas que Relbase entienda. Se llenan al cargar la planilla "Stock actual".
ALTER TABLE public.inventory_items ADD COLUMN IF NOT EXISTS relbase jsonb;

CREATE OR REPLACE FUNCTION public.import_relbase_stock(p_rows jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r jsonb;
  v_name text;
  v_cat public.item_category;
  v_qty numeric;
  v_sub text;
  v_extra jsonb;
  v_item public.inventory_items%ROWTYPE;
  v_lent numeric;
  v_new_avail numeric;
  n_new int := 0;
  n_upd int := 0;
  n_same int := 0;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'bodeguero')) THEN
    RAISE EXCEPTION 'Solo administrador o bodeguero pueden cargar planillas';
  END IF;

  FOR r IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    v_name := regexp_replace(trim(r->>'name'), '\s+', ' ', 'g');
    IF v_name IS NULL OR v_name = '' THEN CONTINUE; END IF;
    v_cat := (r->>'category')::public.item_category;
    v_qty := greatest(coalesce((r->>'quantity')::numeric, 0), 0);
    v_sub := nullif(trim(r->>'subcategory'), '');
    v_extra := CASE WHEN jsonb_typeof(r->'relbase') = 'object' THEN r->'relbase' ELSE NULL END;

    SELECT * INTO v_item FROM public.inventory_items
     WHERE category = v_cat
       AND lower(regexp_replace(trim(name), '\s+', ' ', 'g')) = lower(v_name)
     ORDER BY created_at
     LIMIT 1;

    IF NOT FOUND THEN
      INSERT INTO public.inventory_items (name, category, subcategory, quantity, available_quantity, unit, min_stock, location, relbase)
      VALUES (v_name, v_cat, v_sub, v_qty, v_qty, 'unidad', 0, '', v_extra);
      n_new := n_new + 1;
    ELSIF v_item.available_quantity = v_qty AND coalesce(v_item.subcategory, '') = coalesce(v_sub, '')
          AND (v_extra IS NULL OR coalesce(v_item.relbase, '{}'::jsonb) @> v_extra) THEN
      n_same := n_same + 1;
    ELSE
      -- Relbase informa lo que hay en bodega. Lo que está prestado se suma al total.
      v_lent := greatest(v_item.quantity - v_item.available_quantity, 0);
      v_new_avail := v_qty;
      UPDATE public.inventory_items
         SET available_quantity = v_new_avail,
             quantity = v_new_avail + v_lent,
             subcategory = coalesce(v_sub, subcategory),
             relbase = CASE WHEN v_extra IS NULL THEN relbase ELSE coalesce(relbase, '{}'::jsonb) || v_extra END,
             updated_at = now()
       WHERE id = v_item.id;
      IF v_item.available_quantity <> v_new_avail THEN
        BEGIN
          INSERT INTO public.stock_history (material_id, quantity_change, previous_quantity, new_quantity, change_type, changed_by, notes)
          VALUES (v_item.id, v_new_avail - v_item.available_quantity, v_item.available_quantity, v_new_avail, 'adjustment', auth.uid(), 'Carga planilla Relbase');
        EXCEPTION WHEN others THEN NULL; -- el historial nunca debe frenar la carga
        END;
      END IF;
      n_upd := n_upd + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('created', n_new, 'updated', n_upd, 'unchanged', n_same);
END;
$$;

REVOKE ALL ON FUNCTION public.import_relbase_stock(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.import_relbase_stock(jsonb) TO authenticated;
