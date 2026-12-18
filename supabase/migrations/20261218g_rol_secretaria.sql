-- Perfil "secretaria": igual que administrador, pero SIN gestión de usuarios.
-- (Antes, en otra ejecución: ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'secretaria';)

-- 1) has_role(x, 'admin') también es verdadero para la secretaria
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id
      AND (role = _role OR (_role::text = 'admin' AND role::text = 'secretaria'))
  )
$$;

-- 2) Solo el administrador "de verdad" gestiona usuarios
CREATE OR REPLACE FUNCTION public.is_super_admin(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role::text = 'admin')
$$;
GRANT EXECUTE ON FUNCTION public.is_super_admin(uuid) TO authenticated;

DROP POLICY IF EXISTS "Admins can insert profiles" ON public.profiles;
CREATE POLICY "Admins can insert profiles" ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin(auth.uid()));
DROP POLICY IF EXISTS "Admins can delete profiles" ON public.profiles;
CREATE POLICY "Admins can delete profiles" ON public.profiles FOR DELETE TO authenticated
  USING (public.is_super_admin(auth.uid()));
DROP POLICY IF EXISTS "Admins can update profiles" ON public.profiles;
CREATE POLICY "Admins can update profiles" ON public.profiles FOR UPDATE TO authenticated
  USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()));

DROP POLICY IF EXISTS "Admins can insert roles" ON public.user_roles;
CREATE POLICY "Admins can insert roles" ON public.user_roles FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin(auth.uid()));
DROP POLICY IF EXISTS "Admins can update roles" ON public.user_roles;
CREATE POLICY "Admins can update roles" ON public.user_roles FOR UPDATE TO authenticated
  USING (public.is_super_admin(auth.uid()));
DROP POLICY IF EXISTS "Admins can delete roles" ON public.user_roles;
CREATE POLICY "Admins can delete roles" ON public.user_roles FOR DELETE TO authenticated
  USING (public.is_super_admin(auth.uid()));

-- 3) Borrar usuarios: SOLO el administrador (antes cualquiera podía llamarla)
CREATE OR REPLACE FUNCTION public.delete_user(user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Solo el administrador puede eliminar usuarios';
  END IF;
  IF user_id = auth.uid() THEN
    RAISE EXCEPTION 'No puedes eliminar tu propio usuario';
  END IF;
  DELETE FROM auth.users WHERE id = delete_user.user_id;
EXCEPTION WHEN OTHERS THEN
  RAISE EXCEPTION 'Error al eliminar usuario: %', SQLERRM;
END $$;
REVOKE ALL ON FUNCTION public.delete_user(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.delete_user(uuid) TO authenticated;

-- 4) Usuario y activo: solo administrador. Datos de vacaciones: administrador o secretaria.
CREATE OR REPLACE FUNCTION public.protect_profile_admin_fields()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_super_admin(auth.uid()) THEN
    NEW.username := OLD.username;
    NEW.active := OLD.active;
    IF NOT public.has_role(auth.uid(), 'admin') THEN
      NEW.hire_date := OLD.hire_date;
      NEW.vacation_days_per_year := OLD.vacation_days_per_year;
      NEW.vacation_adjustment := OLD.vacation_adjustment;
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- La secretaria carga RUT y fecha de ingreso de los trabajadores (sin poder tocar nada más del perfil)
CREATE OR REPLACE FUNCTION public.set_worker_data(
  p_user_id uuid, p_rut text, p_hire_date date, p_per_year numeric, p_adjustment numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Solo administrador o secretaria';
  END IF;
  UPDATE public.profiles
     SET rut = nullif(trim(p_rut), ''), hire_date = p_hire_date,
         vacation_days_per_year = COALESCE(p_per_year, 15), vacation_adjustment = COALESCE(p_adjustment, 0)
   WHERE user_id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Trabajador no encontrado'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_worker_data(uuid, text, date, numeric, numeric) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_worker_data(uuid, text, date, numeric, numeric) TO authenticated;

-- 5) Políticas que listan roles a mano (ARRAY['admin', 'bodeguero', …]): agregar 'secretaria'
DO $$
DECLARE p record; q text; c text;
BEGIN
  FOR p IN
    SELECT tablename, policyname, qual, with_check FROM pg_policies
    WHERE schemaname = 'public' AND tablename NOT IN ('profiles', 'user_roles')
      AND (coalesce(qual, '') || coalesce(with_check, '')) LIKE '%''admin''::text%'
      AND (coalesce(qual, '') || coalesce(with_check, '')) NOT LIKE '%secretaria%'
  LOOP
    q := replace(p.qual, '''admin''::text', '''admin''::text, ''secretaria''::text');
    c := replace(p.with_check, '''admin''::text', '''admin''::text, ''secretaria''::text');
    EXECUTE format('ALTER POLICY %I ON public.%I %s %s', p.policyname, p.tablename,
      CASE WHEN q IS NOT NULL THEN 'USING (' || q || ')' ELSE '' END,
      CASE WHEN c IS NOT NULL THEN 'WITH CHECK (' || c || ')' ELSE '' END);
  END LOOP;
END $$;
