-- Avisos por correo y por celular (push).
-- Cada notificación nueva llama a /api/notify (Cloudflare), que manda el correo y el push.

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- 1) Correo para avisos en cada perfil
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS notify_email text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS notify_email_enabled boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.set_my_notify_prefs(p_email text, p_enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v text := nullif(trim(p_email), '');
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'No autorizado'; END IF;
  IF v IS NOT NULL AND v !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN RAISE EXCEPTION 'El correo no es válido'; END IF;
  UPDATE public.profiles SET notify_email = v, notify_email_enabled = COALESCE(p_enabled, true) WHERE user_id = auth.uid();
END $$;

CREATE OR REPLACE FUNCTION public.set_user_notify_email(p_user_id uuid, p_email text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v text := nullif(trim(p_email), '');
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Solo administración'; END IF;
  IF v IS NOT NULL AND v !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN RAISE EXCEPTION 'El correo no es válido'; END IF;
  UPDATE public.profiles SET notify_email = v WHERE user_id = p_user_id;
END $$;

-- 2) Aparatos con avisos activados
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON public.push_subscriptions (user_id);
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Own push subscriptions" ON public.push_subscriptions FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_ua text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'No autorizado'; END IF;
  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  VALUES (auth.uid(), p_endpoint, p_p256dh, p_auth, p_ua)
  ON CONFLICT (endpoint) DO UPDATE SET user_id = auth.uid(), p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, user_agent = EXCLUDED.user_agent;
END $$;

CREATE OR REPLACE FUNCTION public.remove_push_subscription(p_endpoint text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN; END IF;
  DELETE FROM public.push_subscriptions WHERE endpoint = p_endpoint AND user_id = auth.uid();
END $$;

-- 3) Configuración privada (llaves): solo la llave de servicio y el trigger la leen
CREATE TABLE IF NOT EXISTS public.notify_config (key text PRIMARY KEY, value text NOT NULL);
ALTER TABLE public.notify_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notify_config FROM anon, authenticated;
INSERT INTO public.notify_config (key, value)
VALUES ('webhook_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
ON CONFLICT (key) DO NOTHING;

-- 4) Cada notificación nueva avisa a la función de Cloudflare (si falla, no molesta a quien la creó)
CREATE OR REPLACE FUNCTION public.notify_external()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_secret text;
BEGIN
  SELECT value INTO v_secret FROM public.notify_config WHERE key = 'webhook_secret';
  PERFORM net.http_post(
    url := 'https://fesa-gestion.cl/api/notify',
    body := jsonb_build_object('id', NEW.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', v_secret),
    timeout_milliseconds := 8000
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS notifications_notify_external ON public.notifications;
CREATE TRIGGER notifications_notify_external AFTER INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.notify_external();

REVOKE ALL ON FUNCTION public.set_my_notify_prefs(text, boolean) FROM public, anon;
REVOKE ALL ON FUNCTION public.set_user_notify_email(uuid, text) FROM public, anon;
REVOKE ALL ON FUNCTION public.save_push_subscription(text, text, text, text) FROM public, anon;
REVOKE ALL ON FUNCTION public.remove_push_subscription(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_my_notify_prefs(text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_user_notify_email(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_push_subscription(text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_push_subscription(text) TO authenticated;
