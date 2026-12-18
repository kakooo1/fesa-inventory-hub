-- Carga de planillas "Stock actual" de Relbase
-- 1) Categorías EPP y Ropa/Vestuario (las páginas ya las usaban, pero el tipo no las tenía)
ALTER TYPE public.item_category ADD VALUE IF NOT EXISTS 'clothing';
ALTER TYPE public.item_category ADD VALUE IF NOT EXISTS 'epp';

-- 2) Cantidades con decimales (metros de cañería, kilos de refrigerante, litros…)
ALTER TABLE public.inventory_items
  ALTER COLUMN quantity TYPE numeric(14,3) USING quantity::numeric,
  ALTER COLUMN available_quantity TYPE numeric(14,3) USING available_quantity::numeric;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='stock_history' AND column_name='quantity_change') THEN
    ALTER TABLE public.stock_history
      ALTER COLUMN quantity_change TYPE numeric(14,3) USING quantity_change::numeric,
      ALTER COLUMN previous_quantity TYPE numeric(14,3) USING previous_quantity::numeric,
      ALTER COLUMN new_quantity TYPE numeric(14,3) USING new_quantity::numeric;
  END IF;
END $$;

-- 3) Categoría de Relbase (REFRIGERACION, GASFITERIA, EPP, VESTUARIO…)
ALTER TABLE public.inventory_items ADD COLUMN IF NOT EXISTS subcategory text;

-- 4) Cargar / actualizar en un solo paso.
--    p_rows: [{"name": "...", "quantity": 12.5, "category": "material|epp|clothing", "subcategory": "..."}]
--    Busca por nombre (sin importar mayúsculas ni espacios) dentro de la misma categoría:
--    si existe actualiza el stock, si no existe lo crea. Lo que no viene en la planilla no se toca.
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

    SELECT * INTO v_item FROM public.inventory_items
     WHERE category = v_cat
       AND lower(regexp_replace(trim(name), '\s+', ' ', 'g')) = lower(v_name)
     ORDER BY created_at
     LIMIT 1;

    IF NOT FOUND THEN
      INSERT INTO public.inventory_items (name, category, subcategory, quantity, available_quantity, unit, min_stock, location)
      VALUES (v_name, v_cat, v_sub, v_qty, v_qty, 'unidad', 0, '');
      n_new := n_new + 1;
    ELSIF v_item.available_quantity = v_qty AND coalesce(v_item.subcategory, '') = coalesce(v_sub, '') THEN
      n_same := n_same + 1;
    ELSE
      -- Relbase informa lo que hay en bodega. Lo que está prestado se suma al total.
      v_lent := greatest(v_item.quantity - v_item.available_quantity, 0);
      v_new_avail := v_qty;
      UPDATE public.inventory_items
         SET available_quantity = v_new_avail,
             quantity = v_new_avail + v_lent,
             subcategory = coalesce(v_sub, subcategory),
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
