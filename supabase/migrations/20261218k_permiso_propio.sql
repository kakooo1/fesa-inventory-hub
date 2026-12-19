-- Nadie aprueba ni rechaza su propia solicitud de permiso, salvo el administrador (el jefe).
DROP POLICY IF EXISTS "Leave: admin updates" ON public.leave_requests;
CREATE POLICY "Leave: admin updates" ON public.leave_requests FOR UPDATE TO authenticated
  USING (public.is_super_admin(auth.uid()) OR (public.has_role(auth.uid(), 'admin') AND requester_id <> auth.uid()))
  WITH CHECK (public.is_super_admin(auth.uid()) OR (public.has_role(auth.uid(), 'admin') AND requester_id <> auth.uid()));
