-- La secretaria también puede pedir materiales y herramientas (la regla para crear ya lo permite).
-- Nadie aprueba ni rechaza su propia solicitud, salvo el administrador (el jefe). Igual que en los permisos.
CREATE OR REPLACE FUNCTION public.no_self_approval() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected')
     AND auth.uid() IS NOT NULL AND OLD.requester_id = auth.uid()
     AND NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Tu propia solicitud la tiene que aprobar el administrador';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS no_self_approval ON public.material_requests;
CREATE TRIGGER no_self_approval BEFORE UPDATE ON public.material_requests
  FOR EACH ROW EXECUTE FUNCTION public.no_self_approval();
