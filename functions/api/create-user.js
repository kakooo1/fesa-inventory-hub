// Cloudflare Pages Function para crear usuarios
// Esta función se ejecuta en el edge de Cloudflare

export async function onRequestPost(context) {
  const { request, env } = context;

  // CORS headers
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };

  // Handle CORS preflight
  if (request.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Get authorization header
    const authHeader = request.headers.get('Authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'No authorization header' }),
        {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // Get request body
    const body = await request.json();
    const { password, name, role } = body;
    const username = String(body.username || '').trim().toLowerCase();
    // El correo es opcional: si no hay, se usa uno interno que nunca recibe mensajes
    const email = String(body.email || '').trim() || `${username}@usuarios.fesa-gestion.cl`;

    if (!/^[a-z0-9._-]{3,30}$/.test(username)) {
      return new Response(
        JSON.stringify({ error: 'El usuario debe tener entre 3 y 30 caracteres: letras, números, punto o guion, sin espacios' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Validate input
    if (!password || !name || !role) {
      return new Response(
        JSON.stringify({ error: 'Faltan campos requeridos' }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // Get Supabase credentials from environment
    const SUPABASE_URL = env.VITE_SUPABASE_URL;
    const SUPABASE_SERVICE_ROLE_KEY = env.SUPABASE_SERVICE_ROLE_KEY || env.VITE_SUPABASE_SERVICE_ROLE_KEY;
    const SUPABASE_ANON_KEY = env.VITE_SUPABASE_PUBLISHABLE_KEY;

    if (!SUPABASE_SERVICE_ROLE_KEY) {
      return new Response(
        JSON.stringify({ error: 'Service role key no configurado' }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // Verify user is authenticated and has admin role
    const userResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        'Authorization': authHeader,
        'apikey': SUPABASE_ANON_KEY,
      },
    });

    if (!userResponse.ok) {
      return new Response(
        JSON.stringify({ error: 'Usuario no autenticado' }),
        {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const user = await userResponse.json();

    // Check if user has admin role
    const roleResponse = await fetch(
      `${SUPABASE_URL}/rest/v1/user_roles?user_id=eq.${user.id}&select=role`,
      {
        headers: {
          'Authorization': authHeader,
          'apikey': SUPABASE_ANON_KEY,
        },
      }
    );

    const roles = await roleResponse.json();
    if (!roles || roles.length === 0 || roles[0].role !== 'admin') {
      return new Response(
        JSON.stringify({ error: 'No tienes permisos para crear usuarios' }),
        {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // ¿El usuario ya existe?
    const taken = await fetch(`${SUPABASE_URL}/rest/v1/rpc/login_lookup`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        'apikey': SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_username: username }),
    });
    const takenRows = await taken.json().catch(() => []);
    if (Array.isArray(takenRows) && takenRows.length > 0) {
      return new Response(
        JSON.stringify({ error: `El usuario "${username}" ya existe. Elige otro.` }),
        { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Create user using admin API
    const createUserResponse = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        'apikey': SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email,
        password,
        email_confirm: true,
        user_metadata: { name },
      }),
    });

    if (!createUserResponse.ok) {
      const error = await createUserResponse.text();
      return new Response(
        JSON.stringify({ error: `Error al crear usuario: ${error}` }),
        {
          status: createUserResponse.status,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const authData = await createUserResponse.json();
    const userId = authData.id;

    // Wait longer for trigger to create profile and initial role
    await new Promise((resolve) => setTimeout(resolve, 2000));

    // Update profile
    await fetch(`${SUPABASE_URL}/rest/v1/profiles?user_id=eq.${userId}`, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        'apikey': SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal',
      },
      body: JSON.stringify({
        name,
        username,
        active: true,
      }),
    });

    // Delete ALL existing roles for this user (including any created by triggers)
    await fetch(`${SUPABASE_URL}/rest/v1/user_roles?user_id=eq.${userId}`, {
      method: 'DELETE',
      headers: {
        'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        'apikey': SUPABASE_SERVICE_ROLE_KEY,
      },
    });

    // Small delay to ensure delete completes
    await new Promise((resolve) => setTimeout(resolve, 300));

    // Insert the correct role specified by admin
    const roleInsertResponse = await fetch(`${SUPABASE_URL}/rest/v1/user_roles`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        'apikey': SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal',
      },
      body: JSON.stringify({
        user_id: userId,
        role,
      }),
    });

    if (!roleInsertResponse.ok) {
      const error = await roleInsertResponse.text();
      return new Response(
        JSON.stringify({ error: `Error al asignar rol: ${error}` }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        user: {
          id: userId,
          email: authData.email,
          username,
          name,
          role,
        },
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (error) {
    return new Response(
      JSON.stringify({ error: error.message || 'Error interno del servidor' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
}
