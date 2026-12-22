-- La tabla role_permissions estaba abierta: cualquiera con la llave pública podía leerla y modificarla.
-- La plataforma no la usa; se deja solo de lectura para usuarios con sesión y escritura solo para el administrador.
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "role_permissions_leer" ON public.role_permissions;
DROP POLICY IF EXISTS "role_permissions_admin" ON public.role_permissions;
CREATE POLICY "role_permissions_leer" ON public.role_permissions FOR SELECT TO authenticated USING (true);
CREATE POLICY "role_permissions_admin" ON public.role_permissions FOR ALL TO authenticated USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()));
REVOKE ALL ON public.role_permissions FROM anon;
