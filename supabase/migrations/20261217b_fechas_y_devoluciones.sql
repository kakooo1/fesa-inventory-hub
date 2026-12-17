-- =====================================================================
-- FESA Gestión — Fechas en solicitudes y devoluciones desde la solicitud
-- Se puede ejecutar más de una vez sin romper nada.
-- =====================================================================

-- Fechas que elige quien pide
ALTER TABLE public.material_requests ADD COLUMN IF NOT EXISTS needed_by DATE;
ALTER TABLE public.material_requests ADD COLUMN IF NOT EXISTS expected_return DATE;

-- Cada préstamo sabe de qué solicitud viene
ALTER TABLE public.loans ADD COLUMN IF NOT EXISTS request_id UUID REFERENCES public.material_requests(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS loans_request_id_idx ON public.loans(request_id);

-- Vincular préstamos antiguos creados desde solicitudes (por la nota "#xxxxxxxx")
UPDATE public.loans l
   SET request_id = mr.id
  FROM public.material_requests mr
 WHERE l.request_id IS NULL
   AND l.notes LIKE '%#' || left(mr.id::text, 8) || '%';

-- Retiro: usa la fecha de devolución elegida y deja el préstamo vinculado
CREATE OR REPLACE FUNCTION public.mark_request_picked_up(p_request_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.material_requests;
  it RECORD;
  v_name TEXT;
  v_tag TEXT := left(p_request_id::text, 8);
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

  -- fin del día elegido (hora de Chile); si no eligió, 7 días
  v_due := COALESCE((r.expected_return + time '23:59') AT TIME ZONE 'America/Santiago', now() + interval '7 days');

  SELECT name INTO v_name FROM public.profiles WHERE user_id = r.requester_id;

  FOR it IN
    SELECT ii.id AS item_id, COALESCE(mri.quantity_approved, mri.quantity_requested) AS qty
    FROM public.material_request_items mri
    JOIN public.inventory_items ii ON ii.id = mri.material_id
    WHERE mri.request_id = p_request_id AND ii.category = 'tool'
      AND COALESCE(mri.quantity_approved, mri.quantity_requested) > 0
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.loans l
      WHERE l.item_id = it.item_id
        AND (l.request_id = p_request_id OR l.notes LIKE '%#' || v_tag || '%')
    ) THEN
      INSERT INTO public.loans (item_id, quantity, borrowed_by, borrower_name, borrowed_at, expected_return, notes, created_by, request_id)
      VALUES (it.item_id, it.qty, r.requester_id::text, COALESCE(v_name, 'Sin nombre'), now(), v_due,
              'Préstamo de solicitud #' || v_tag, auth.uid(), p_request_id);
    END IF;
  END LOOP;

  UPDATE public.material_requests
     SET status = 'returned', picked_up_by = auth.uid(), picked_up_at = now()
   WHERE id = p_request_id;

  INSERT INTO public.notifications (recipient_role, title, message, description, notification_type, material_request_id, created_by)
  VALUES
    ('bodeguero', 'Materiales retirados', '', COALESCE(v_name,'Un usuario') || ' retiró los materiales de la solicitud #' || v_tag, 'material_request', p_request_id, auth.uid()),
    ('admin',     'Materiales retirados', '', COALESCE(v_name,'Un usuario') || ' retiró los materiales de la solicitud #' || v_tag, 'material_request', p_request_id, auth.uid());
END $$;
GRANT EXECUTE ON FUNCTION public.mark_request_picked_up(UUID) TO authenticated;
