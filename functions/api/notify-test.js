// Botón "Enviar aviso de prueba" de la plataforma: manda un aviso al propio usuario y cuenta qué salió.
import { supa, deliver } from './_lib.js';

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });

export async function onRequestPost({ request, env }) {
  try {
    const auth = request.headers.get('Authorization') || '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'Sin sesión' }, 401);
    const r = await fetch(`${env.VITE_SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY, Authorization: auth },
    });
    if (!r.ok) return json({ error: 'Sesión no válida' }, 401);
    const user = await r.json();
    const summary = await deliver(env, [user.id], {
      title: 'Aviso de prueba',
      body: 'Si ves esto, los avisos de FESA Gestión funcionan en este aparato.',
      url: '/notifications',
      tag: 'prueba',
    });
    return json(summary);
  } catch (e) {
    return json({ error: String(e.message || e) }, 500);
  }
}
