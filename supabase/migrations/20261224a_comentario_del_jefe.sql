-- Comentario del jefe (o la secretaria) en una solicitud, aparte de las notas del trabajador.
ALTER TABLE public.material_requests ADD COLUMN IF NOT EXISTS admin_comment text;
ALTER TABLE public.material_requests ADD COLUMN IF NOT EXISTS admin_comment_by text;
ALTER TABLE public.material_requests ADD COLUMN IF NOT EXISTS admin_comment_at timestamptz;

-- p_notify = false cuando el comentario va junto con el aviso de aprobada o rechazada.
CREATE OR REPLACE FUNCTION public.comment_material_request(p_request_id uuid, p_comment text, p_notify boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_text text := NULLIF(btrim(COALESCE(p_comment, '')), '');
  v_name text;
  r public.material_requests%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Solo administración puede comentar';
  END IF;
  IF length(v_text) > 500 THEN RAISE EXCEPTION 'El comentario es muy largo (máximo 500 letras)'; END IF;
  SELECT * INTO r FROM public.material_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La solicitud no existe'; END IF;
  SELECT name INTO v_name FROM public.profiles WHERE user_id = auth.uid();
  UPDATE public.material_requests
     SET admin_comment = v_text,
         admin_comment_by = CASE WHEN v_text IS NOT NULL THEN v_name END,
         admin_comment_at = CASE WHEN v_text IS NOT NULL THEN now() END
   WHERE id = p_request_id;
  IF p_notify AND v_text IS NOT NULL AND r.requester_id <> auth.uid() THEN
    INSERT INTO public.notifications (recipient_id, title, message, description, notification_type, material_request_id, created_by)
    VALUES (r.requester_id, 'Comentario en tu solicitud N° ' || r.folio, '', COALESCE(v_name, 'Administración') || ': ' || v_text, 'material_request', p_request_id, auth.uid());
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.comment_material_request(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.comment_material_request(uuid, text, boolean) TO authenticated;
NOTIFY pgrst, 'reload schema';
