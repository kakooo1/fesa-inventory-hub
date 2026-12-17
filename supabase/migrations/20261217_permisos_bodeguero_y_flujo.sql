-- =====================================================================
-- FESA Gestión — Permisos del bodeguero, flujo de solicitudes y alertas
-- Ajustado a la estructura REAL de la base (revisada el 17-12-2026).
-- Se puede ejecutar más de una vez sin romper nada.
-- =====================================================================

-- 1. INVENTARIO: el bodeguero puede agregar, editar y borrar productos
DROP POLICY IF EXISTS "Admins and supervisors can insert items" ON public.inventory_items;
DROP POLICY IF EXISTS "Admins and supervisors can update items" ON public.inventory_items;
DROP POLICY IF EXISTS "Admins can delete items" ON public.inventory_items;
DROP POLICY IF EXISTS "Staff can insert items" ON public.inventory_items;
DROP POLICY IF EXISTS "Staff can update items" ON public.inventory_items;
DROP POLICY IF EXISTS "Admins and bodegueros can delete items" ON public.inventory_items;

CREATE POLICY "Staff can insert items" ON public.inventory_items FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'supervisor') OR public.has_role(auth.uid(),'bodeguero'));
CREATE POLICY "Staff can update items" ON public.inventory_items FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'supervisor') OR public.has_role(auth.uid(),'bodeguero'));
CREATE POLICY "Admins and bodegueros can delete items" ON public.inventory_items FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'bodeguero'));

-- 2. VEHÍCULOS: igual que inventario
DROP POLICY IF EXISTS "Admins and supervisors can insert vehicles" ON public.vehicles;
DROP POLICY IF EXISTS "Admins and supervisors can update vehicles" ON public.vehicles;
DROP POLICY IF EXISTS "Admins can delete vehicles" ON public.vehicles;
DROP POLICY IF EXISTS "Staff can insert vehicles" ON public.vehicles;
DROP POLICY IF EXISTS "Staff can update vehicles" ON public.vehicles;
DROP POLICY IF EXISTS "Admins and bodegueros can delete vehicles" ON public.vehicles;

CREATE POLICY "Staff can insert vehicles" ON public.vehicles FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'supervisor') OR public.has_role(auth.uid(),'bodeguero'));
CREATE POLICY "Staff can update vehicles" ON public.vehicles FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'supervisor') OR public.has_role(auth.uid(),'bodeguero'));
CREATE POLICY "Admins and bodegueros can delete vehicles" ON public.vehicles FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'bodeguero'));

-- 3. DETALLE DE SOLICITUDES: el jefe/bodeguero puede registrar cantidades aprobadas
DROP POLICY IF EXISTS "Admins and bodegueros can update request items" ON public.material_request_items;
CREATE POLICY "Admins and bodegueros can update request items" ON public.material_request_items FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'bodeguero'));

-- 4. NOTIFICACIONES: columnas que la app usa y que faltaban
ALTER TABLE public.notifications ALTER COLUMN message SET DEFAULT '';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS notification_type TEXT;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS vehicle_id UUID REFERENCES public.vehicles(id) ON DELETE CASCADE;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS material_request_id UUID REFERENCES public.material_requests(id) ON DELETE CASCADE;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS created_by UUID;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;

-- Una alerta dirigida a una persona (recipient_id) la ve solo esa persona;
-- las demás las ve todo el rol. El admin ve todas.
DROP POLICY IF EXISTS "Users can view their notifications" ON public.notifications;
DROP POLICY IF EXISTS "Users can update their notifications" ON public.notifications;
CREATE POLICY "Users can view their notifications" ON public.notifications FOR SELECT TO authenticated
  USING (
    recipient_id = auth.uid()
    OR (recipient_id IS NULL AND EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role::text = notifications.recipient_role))
    OR public.has_role(auth.uid(),'admin')
  );
CREATE POLICY "Users can update their notifications" ON public.notifications FOR UPDATE TO authenticated
  USING (
    recipient_id = auth.uid()
    OR (recipient_id IS NULL AND EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role::text = notifications.recipient_role))
    OR public.has_role(auth.uid(),'admin')
  );

-- Alertas en tiempo real
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='notifications') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END $$;

-- 5. RETIRO DE SOLICITUD (lo hace quien pidió): marca retirada y crea UN préstamo por herramienta
CREATE OR REPLACE FUNCTION public.mark_request_picked_up(p_request_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.material_requests;
  it RECORD;
  v_name TEXT;
  v_tag TEXT := left(p_request_id::text, 8);
BEGIN
  SELECT * INTO r FROM public.material_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Solicitud no encontrada'; END IF;
  IF r.requester_id <> auth.uid() AND NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'bodeguero')) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  IF r.status <> 'approved' OR NOT COALESCE(r.ready_for_pickup, false) THEN
    RAISE EXCEPTION 'La solicitud no está lista para retiro';
  END IF;

  SELECT name INTO v_name FROM public.profiles WHERE user_id = r.requester_id;

  FOR it IN
    SELECT ii.id AS item_id, COALESCE(mri.quantity_approved, mri.quantity_requested) AS qty
    FROM public.material_request_items mri
    JOIN public.inventory_items ii ON ii.id = mri.material_id
    WHERE mri.request_id = p_request_id AND ii.category = 'tool'
  LOOP
    -- evita duplicar préstamos creados por la versión anterior (al aprobar)
    IF NOT EXISTS (SELECT 1 FROM public.loans l WHERE l.item_id = it.item_id AND l.notes LIKE '%#' || v_tag || '%') THEN
      INSERT INTO public.loans (item_id, quantity, borrowed_by, borrower_name, borrowed_at, expected_return, notes, created_by)
      VALUES (it.item_id, it.qty, r.requester_id::text, COALESCE(v_name, 'Sin nombre'), now(), now() + interval '30 days',
              'Préstamo de solicitud #' || v_tag, auth.uid());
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

-- 6. PRÉSTAMOS VENCIDOS: una alerta por préstamo (a bodeguero, admin y a quien lo tiene)
ALTER TABLE public.loans ADD COLUMN IF NOT EXISTS overdue_notified_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.notify_overdue_loans()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l RECORD;
  n INTEGER := 0;
  v_msg TEXT;
  v_role TEXT;
BEGIN
  FOR l IN
    SELECT lo.id, lo.quantity, lo.borrowed_by, COALESCE(lo.borrower_name, lo.borrowed_by) AS who, ii.name AS item
    FROM public.loans lo JOIN public.inventory_items ii ON ii.id = lo.item_id
    WHERE lo.returned_at IS NULL AND lo.expected_return < now() AND lo.overdue_notified_at IS NULL
    FOR UPDATE OF lo SKIP LOCKED
  LOOP
    v_msg := l.who || ' tiene ' || l.quantity || ' x "' || l.item || '" con el plazo de devolución vencido';
    INSERT INTO public.notifications (recipient_role, title, message, description, notification_type, created_by)
    VALUES ('bodeguero','Préstamo vencido','',v_msg,'loan',NULL),
           ('admin','Préstamo vencido','',v_msg,'loan',NULL);
    -- si el préstamo es de un usuario del sistema, avisarle también a él
    IF l.borrowed_by ~ '^[0-9a-f-]{36}$' THEN
      SELECT role::text INTO v_role FROM public.user_roles WHERE user_id = l.borrowed_by::uuid LIMIT 1;
      IF v_role IS NOT NULL THEN
        INSERT INTO public.notifications (recipient_role, recipient_id, title, message, description, notification_type)
        VALUES (v_role, l.borrowed_by::uuid, 'Tienes un préstamo vencido', '', 'Debes devolver ' || l.quantity || ' x "' || l.item || '"', 'loan');
      END IF;
    END IF;
    UPDATE public.loans SET overdue_notified_at = now() WHERE id = l.id;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
GRANT EXECUTE ON FUNCTION public.notify_overdue_loans() TO authenticated;
