-- Tablero de estado de solicitudes: datos mínimos, sin abrir las tablas al perfil "pantalla".
CREATE OR REPLACE FUNCTION public.board_requests()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = auth.uid()
      AND role::text IN ('pantalla','admin','secretaria','bodeguero','supervisor')
  ) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(x ORDER BY (x->>'sort')::timestamptz DESC) FROM (
      SELECT jsonb_build_object(
        'id', mr.id,
        'folio', mr.folio,
        'stage', CASE
                   WHEN mr.status = 'pending' THEN 'por_aprobar'
                   WHEN mr.status = 'approved' AND COALESCE(mr.ready_for_pickup, false) THEN 'lista'
                   WHEN mr.status = 'approved' THEN 'preparar'
                   WHEN mr.status = 'returned' THEN 'entregada'
                   ELSE 'rechazada' END,
        'requester', COALESCE(p.name, '—'),
        'task_number', mr.task_number,
        'created_at', mr.created_at,
        'needed_by', mr.needed_by,
        'sort', COALESCE(mr.picked_up_at, mr.created_at),
        'items', COALESCE((
          SELECT string_agg(ii.name || ' × ' || trim(trailing '.' FROM trim(trailing '0' FROM mri.quantity_requested::numeric(12,3)::text)), ', ' ORDER BY ii.name)
            FROM public.material_request_items mri JOIN public.inventory_items ii ON ii.id = mri.material_id
           WHERE mri.request_id = mr.id), '')
      ) AS x
      FROM public.material_requests mr
      LEFT JOIN public.profiles p ON p.user_id = mr.requester_id
      WHERE mr.status IN ('pending', 'approved')
         OR (mr.status = 'returned' AND mr.picked_up_at >= date_trunc('day', now() AT TIME ZONE 'America/Santiago') AT TIME ZONE 'America/Santiago')
    ) s
  ), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.board_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.board_requests() TO authenticated;
