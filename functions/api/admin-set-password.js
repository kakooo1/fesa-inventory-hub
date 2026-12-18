// Cloudflare Pages Function: el ADMINISTRADOR asigna una clave nueva a un usuario
// (por ejemplo, cuando la olvidó). Nadie puede ver las claves: solo cambiarlas.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export async function onRequestOptions() {
  return new Response(null, { headers: cors });
}

export async function onRequestPost({ request, env }) {
  const URL = env.VITE_SUPABASE_URL;
  const SECRET = env.SUPABASE_SERVICE_ROLE_KEY || env.VITE_SUPABASE_SERVICE_ROLE_KEY;
  const PUBLIC_KEY = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!URL || !SECRET || !PUBLIC_KEY) return json({ error: 'Servidor sin configurar' }, 500);

  const authHeader = request.headers.get('Authorization');
  if (!authHeader) return json({ error: 'No autenticado' }, 401);

  // Quién hace la petición
  const me = await fetch(`${URL}/auth/v1/user`, { headers: { Authorization: authHeader, apikey: PUBLIC_KEY } });
  if (!me.ok) return json({ error: 'No autenticado' }, 401);
  const caller = await me.json();

  // ¿Es administrador?
  const rolesRes = await fetch(`${URL}/rest/v1/user_roles?user_id=eq.${caller.id}&select=role`, {
    headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}` },
  });
  const roles = await rolesRes.json().catch(() => []);
  if (!Array.isArray(roles) || !roles.some(r => r.role === 'admin')) {
    return json({ error: 'Solo un administrador puede cambiar claves de otros usuarios' }, 403);
  }

  let userId = '';
  let password = '';
  try {
    const body = await request.json();
    userId = String(body.user_id || '');
    password = String(body.password || '');
  } catch {
    return json({ error: 'Solicitud inválida' }, 400);
  }
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return json({ error: 'Usuario inválido' }, 400);
  if (password.length < 6) return json({ error: 'La clave debe tener al menos 6 caracteres' }, 400);

  const res = await fetch(`${URL}/auth/v1/admin/users/${userId}`, {
    method: 'PUT',
    headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) {
    const t = await res.text();
    return json({ error: `No se pudo cambiar la clave: ${t}` }, res.status);
  }
  return json({ success: true });
}
