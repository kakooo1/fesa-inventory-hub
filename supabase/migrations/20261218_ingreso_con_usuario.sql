-- =====================================================================
-- FESA Gestión — Ingreso con nombre de usuario
-- Se puede ejecutar más de una vez sin romper nada.
-- =====================================================================

-- 1. Columna de usuario (única, sin distinguir mayúsculas)
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS username TEXT;

-- 2. Usuario para las cuentas existentes, tomado del correo (jperez@fesa.cl -> jperez).
--    Si se repite, se agrega un número (jperez2, jperez3...).
DO $$
DECLARE
  p RECORD;
  base TEXT;
  candidate TEXT;
  n INTEGER;
BEGIN
  FOR p IN SELECT id, email, name FROM public.profiles WHERE username IS NULL OR username = '' ORDER BY created_at LOOP
    base := lower(regexp_replace(split_part(COALESCE(p.email, ''), '@', 1), '[^a-zA-Z0-9._-]', '', 'g'));
    IF base = '' THEN
      base := lower(regexp_replace(COALESCE(p.name, 'usuario'), '[^a-zA-Z0-9]', '', 'g'));
    END IF;
    IF base = '' THEN base := 'usuario'; END IF;
    base := left(base, 26);
    IF length(base) < 3 THEN base := base || 'usr'; END IF;
    candidate := base;
    n := 1;
    WHILE EXISTS (SELECT 1 FROM public.profiles WHERE lower(username) = candidate) LOOP
      n := n + 1;
      candidate := base || n;
    END LOOP;
    UPDATE public.profiles SET username = candidate WHERE id = p.id;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_username_lower_key ON public.profiles (lower(username));

-- Solo letras, números, punto, guion y guion bajo; entre 3 y 30 caracteres
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_username_format;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_username_format
  CHECK (username IS NULL OR username ~ '^[a-zA-Z0-9._-]{3,30}$');

-- 3. El administrador puede editar el perfil de cualquier usuario (nombre, usuario, activo).
--    Antes solo cada uno podía editar el suyo y los cambios del admin se perdían.
DROP POLICY IF EXISTS "Admins can update profiles" ON public.profiles;
CREATE POLICY "Admins can update profiles" ON public.profiles FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- 4. Buscar el correo de un usuario para iniciar sesión.
--    Solo la puede usar el servidor (Cloudflare) con la llave secreta: nadie desde
--    el navegador puede averiguar correos probando nombres de usuario.
CREATE OR REPLACE FUNCTION public.login_lookup(p_username TEXT)
RETURNS TABLE (email TEXT, active BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.email, p.active FROM public.profiles p
  WHERE lower(p.username) = lower(trim(p_username))
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.login_lookup(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.login_lookup(TEXT) TO service_role;
