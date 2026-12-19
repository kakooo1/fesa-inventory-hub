// Entrega la llave pública para activar los avisos en el celular (la crea la primera vez).
import { supa, getVapid } from './_lib.js';

export async function onRequestGet({ env }) {
  try {
    const vapid = await getVapid(supa(env));
    return new Response(JSON.stringify({ publicKey: vapid.publicKey }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e.message || e) }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}
