// La base de datos llama a esta función cada vez que nace una notificación.
// Ella decide a quién avisar y lo manda por correo y por push.
import { supa, deliver } from './_lib.js';

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });

export async function onRequestPost(context) {
  const { request, env } = context;
  try {
    const db = supa(env);
    const given = request.headers.get('x-notify-secret') || '';
    const rows = await db.get('notify_config?key=eq.webhook_secret&select=value');
    if (!rows[0] || !given || given !== rows[0].value) return json({ error: 'No autorizado' }, 401);

    const { id } = await request.json();
    if (!id) return json({ error: 'Falta id' }, 400);
    const [n] = await db.get(`notifications?id=eq.${encodeURIComponent(id)}&select=*`);
    if (!n) return json({ error: 'Notificación no encontrada' }, 404);

    let userIds = [];
    if (n.recipient_id) {
      userIds = [n.recipient_id];
    } else if (n.recipient_role) {
      // Lo dirigido a "admin" también le sirve a la secretaria, que ve lo mismo en la plataforma
      const roles = n.recipient_role === 'admin' ? ['admin', 'secretaria'] : [n.recipient_role];
      const rr = await db.get(`user_roles?role=in.(${roles.join(',')})&select=user_id`);
      userIds = rr.map(r => r.user_id);
    }
    userIds = userIds.filter(u => u !== n.created_by); // no se avisa a quien hizo la acción

    const work = deliver(env, userIds, {
      title: n.title,
      body: n.description || n.message || '',
      url: '/notifications',
      tag: `n-${n.id}`,
    });
    if (context.waitUntil) context.waitUntil(work.catch(() => {}));
    else await work;
    return json({ ok: true, recipients: userIds.length }, 202);
  } catch (e) {
    return json({ error: String(e.message || e) }, 500);
  }
}
