-- =====================================================================
-- FESA Gestión — Poder borrar usuarios sin perder el historial
-- Al borrar un usuario, las referencias a él quedan vacías (NULL) en vez de
-- bloquear el borrado. Sus solicitudes NO se borran (antes se borraban).
-- Sus alertas personales sí se borran.
-- =====================================================================

-- Solicitudes: quien aprobó/rechazó/preparó/retiró
ALTER TABLE public.material_requests DROP CONSTRAINT IF EXISTS material_requests_approved_by_fkey;
ALTER TABLE public.material_requests ADD CONSTRAINT material_requests_approved_by_fkey
  FOREIGN KEY (approved_by) REFERENCES public.profiles(user_id) ON DELETE SET NULL;

ALTER TABLE public.material_requests DROP CONSTRAINT IF EXISTS material_requests_rejected_by_fkey;
ALTER TABLE public.material_requests ADD CONSTRAINT material_requests_rejected_by_fkey
  FOREIGN KEY (rejected_by) REFERENCES public.profiles(user_id) ON DELETE SET NULL;

ALTER TABLE public.material_requests DROP CONSTRAINT IF EXISTS material_requests_marked_ready_by_fkey;
ALTER TABLE public.material_requests ADD CONSTRAINT material_requests_marked_ready_by_fkey
  FOREIGN KEY (marked_ready_by) REFERENCES public.profiles(user_id) ON DELETE SET NULL;

ALTER TABLE public.material_requests DROP CONSTRAINT IF EXISTS material_requests_picked_up_by_fkey;
ALTER TABLE public.material_requests ADD CONSTRAINT material_requests_picked_up_by_fkey
  FOREIGN KEY (picked_up_by) REFERENCES public.profiles(user_id) ON DELETE SET NULL;

-- Solicitudes: quien pidió (antes se borraban sus solicitudes; ahora se conservan)
ALTER TABLE public.material_requests ALTER COLUMN requester_id DROP NOT NULL;
ALTER TABLE public.material_requests DROP CONSTRAINT IF EXISTS material_requests_requester_id_fkey;
ALTER TABLE public.material_requests ADD CONSTRAINT material_requests_requester_id_fkey
  FOREIGN KEY (requester_id) REFERENCES public.profiles(user_id) ON DELETE SET NULL;

-- Historial de stock
ALTER TABLE public.stock_history DROP CONSTRAINT IF EXISTS stock_history_changed_by_fkey;
ALTER TABLE public.stock_history ADD CONSTRAINT stock_history_changed_by_fkey
  FOREIGN KEY (changed_by) REFERENCES public.profiles(user_id) ON DELETE SET NULL;

-- Alertas personales del usuario: se borran con él
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_recipient_id_fkey;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_recipient_id_fkey
  FOREIGN KEY (recipient_id) REFERENCES public.profiles(user_id) ON DELETE CASCADE;

-- Reparaciones
ALTER TABLE public.equipment_repairs DROP CONSTRAINT IF EXISTS equipment_repairs_technician_assigned_to_fkey;
ALTER TABLE public.equipment_repairs ADD CONSTRAINT equipment_repairs_technician_assigned_to_fkey
  FOREIGN KEY (technician_assigned_to) REFERENCES public.profiles(user_id) ON DELETE SET NULL;

ALTER TABLE public.equipment_repairs ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE public.equipment_repairs DROP CONSTRAINT IF EXISTS equipment_repairs_created_by_fkey;
ALTER TABLE public.equipment_repairs ADD CONSTRAINT equipment_repairs_created_by_fkey
  FOREIGN KEY (created_by) REFERENCES public.profiles(user_id) ON DELETE SET NULL;
