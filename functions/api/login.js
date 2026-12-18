// Cloudflare Pages Function: iniciar sesión con NOMBRE DE USUARIO.
// Busca el correo del usuario en el servidor (con la llave secreta) e inicia la sesión,
// así el navegador nunca puede averiguar el correo de otra persona.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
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

  let username = '';
  let password = '';
  try {
    const body = await request.json();
    username = String(body.username || '').trim();
    password = String(body.password || '');
  } catch {
    return json({ error: 'Solicitud inválida' }, 400);
  }
  if (!username || !password) return json({ error: 'Ingresa tu usuario y contraseña' }, 400);

  // 1) Buscar el correo del usuario
  const lookup = await fetch(`${URL}/rest/v1/rpc/login_lookup`, {
    method: 'POST',
    headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_username: username }),
  });
  if (!lookup.ok) return json({ error: 'No se pudo verificar el usuario' }, 500);
  const rows = await lookup.json();
  const found = Array.isArray(rows) ? rows[0] : null;

  // Mismo mensaje si el usuario no existe o la clave está mal (no revela cuál falló)
  if (!found || !found.email) return json({ error: 'Usuario o contraseña incorrectos' }, 400);
  if (found.active === false) return json({ error: 'Tu usuario está desactivado. Habla con el administrador.' }, 403);

  // 2) Iniciar sesión con ese correo
  const auth = await fetch(`${URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: PUBLIC_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: found.email, password }),
  });
  const data = await auth.json().catch(() => ({}));
  if (!auth.ok) {
    if (auth.status === 429) return json({ error: 'Demasiados intentos. Espera unos minutos.' }, 429);
    return json({ error: 'Usuario o contraseña incorrectos' }, 400);
  }

  return json({ access_token: data.access_token, refresh_token: data.refresh_token });
}
