-- La consulta de salidas ahora devuelve también el producto (item_id) para poder cruzarlo con el código de Relbase.
DROP FUNCTION IF EXISTS public.relbase_salidas(timestamptz, timestamptz);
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
         mr.picked_up_at, 'Solicitud'::text, '#' || mr.folio::text, p.name, mr.task_number
    FROM public.material_requests mr
    JOIN public.material_request_items mri ON mri.request_id = mr.id
    JOIN public.inventory_items ii ON ii.id = mri.material_id
    LEFT JOIN public.profiles p ON p.user_id = mr.requester_id
   WHERE mr.status = 'returned' AND mr.picked_up_at >= p_from AND mr.picked_up_at < p_to
     AND NOT (ii.category = 'tool' OR ii.returnable)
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
