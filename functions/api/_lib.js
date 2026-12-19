// Utilidades compartidas por las funciones de avisos (correo + notificaciones push).
// No exporta handlers, por eso Cloudflare no la publica como ruta.

const enc = new TextEncoder();

export const b64u = {
  enc(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  dec(str) {
    let s = String(str).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  },
};

function concat(...arrs) {
  const len = arrs.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
}

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8);
  return new Uint8Array(bits);
}

/**
 * Cifra el mensaje para un suscriptor (RFC 8291, aes128gcm).
 * `opts.asKeys` y `opts.salt` solo se usan en las pruebas.
 */
export async function encryptPayload(sub, payload, opts = {}) {
  const uaPub = b64u.dec(sub.p256dh);
  const authSecret = b64u.dec(sub.auth);
  const asKeys = opts.asKeys || await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', asKeys.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asKeys.privateKey, 256));
  const salt = opts.salt || crypto.getRandomValues(new Uint8Array(16));

  const prk = await hkdf(authSecret, ecdh, concat(enc.encode('WebPush: info\0'), uaPub, asPub), 32);
  const cek = await hkdf(salt, prk, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, prk, enc.encode('Content-Encoding: nonce\0'), 12);

  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const data = concat(payload, new Uint8Array([2])); // 0x02 = último bloque, sin relleno
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, data));
  const rs = new Uint8Array([0, 0, 0x10, 0]); // tamaño de bloque 4096
  return concat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}

async function vapidAuth(endpoint, vapid, subject) {
  const aud = new URL(endpoint).origin;
  const header = b64u.enc(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u.enc(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey('jwk', vapid.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${claims}`)));
  return `vapid t=${header}.${claims}.${b64u.enc(sig)}, k=${vapid.publicKey}`;
}

/** Envía un aviso push. Devuelve el código HTTP del servicio del navegador. */
export async function sendPush(sub, message, vapid, subject = 'mailto:avisos@fesa-gestion.cl') {
  const body = await encryptPayload(sub, enc.encode(JSON.stringify(message)));
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidAuth(sub.endpoint, vapid, subject),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'high',
    },
    body,
  });
  return res.status;
}

/* ---------------- Supabase (con la llave de servicio) ---------------- */

export function supa(env) {
  const url = env.VITE_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY || env.VITE_SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Falta configuración de Supabase');
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  return {
    url,
    async get(path) {
      const r = await fetch(`${url}/rest/v1/${path}`, { headers });
      if (!r.ok) throw new Error(`Supabase ${r.status}: ${(await r.text()).slice(0, 200)}`);
      return r.json();
    },
    async post(path, body, prefer = 'return=minimal') {
      const r = await fetch(`${url}/rest/v1/${path}`, { method: 'POST', headers: { ...headers, Prefer: prefer }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(`Supabase ${r.status}: ${(await r.text()).slice(0, 200)}`);
    },
    async del(path) {
      await fetch(`${url}/rest/v1/${path}`, { method: 'DELETE', headers });
    },
  };
}

/** Llaves VAPID: se crean solas la primera vez y se guardan en la base (solo la llave de servicio las ve). */
export async function getVapid(db) {
  const read = async () => {
    const rows = await db.get('notify_config?key=eq.vapid&select=value');
    return rows[0] ? JSON.parse(rows[0].value) : null;
  };
  let v = await read();
  if (v) return v;
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const publicKey = b64u.enc(await crypto.subtle.exportKey('raw', pair.publicKey));
  await db.post('notify_config', { key: 'vapid', value: JSON.stringify({ publicKey, privateJwk }) }, 'resolution=ignore-duplicates,return=minimal');
  v = await read(); // si dos procesos la crearon a la vez, queda una sola
  return v;
}

/* ---------------- Entrega ---------------- */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function emailHtml(title, body, link) {
  return `<!doctype html><html><body style="margin:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;">
<div style="max-width:520px;margin:24px auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">
  <div style="background:#1e3a8a;color:#ffffff;padding:16px 24px;font-size:18px;font-weight:bold;">FESA Gestión</div>
  <div style="padding:24px;">
    <h2 style="margin:0 0 12px 0;font-size:20px;color:#111827;">${esc(title)}</h2>
    <p style="margin:0 0 24px 0;font-size:16px;line-height:1.5;color:#374151;">${esc(body)}</p>
    <a href="${esc(link)}" style="display:inline-block;background:#f97316;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:8px;">Abrir FESA Gestión</a>
  </div>
  <div style="padding:12px 24px;font-size:12px;color:#6b7280;border-top:1px solid #e5e7eb;">Este es un aviso automático. Puedes cambiar dónde recibes los avisos en la plataforma, en "Mis avisos".</div>
</div></body></html>`;
}

export const SITE = 'https://fesa-gestion.cl';

/**
 * Manda el aviso a las personas indicadas: correo (si hay uno y la llave de Resend) y push (a cada aparato activado).
 * Devuelve un resumen para diagnóstico.
 */
export async function deliver(env, userIds, msg) {
  const db = supa(env);
  const ids = [...new Set(userIds.filter(Boolean))];
  const summary = { recipients: ids.length, emails: 0, emailSkipped: null, pushSent: 0, pushFailed: 0 };
  if (!ids.length) return summary;
  const inList = ids.join(',');

  const profs = await db.get(`profiles?user_id=in.(${inList})&select=user_id,name,email,notify_email,notify_email_enabled,active`);
  const subs = await db.get(`push_subscriptions?user_id=in.(${inList})&select=id,user_id,endpoint,p256dh,auth`);
  const link = SITE + (msg.url || '/notifications');

  // ----- correo
  const addresses = new Set();
  for (const p of profs) {
    if (p.active === false || p.notify_email_enabled === false) continue;
    const addr = p.notify_email || (p.email && !p.email.endsWith('@usuarios.fesa-gestion.cl') ? p.email : null);
    if (addr) addresses.add(addr.trim().toLowerCase());
  }
  if (!env.RESEND_API_KEY) {
    summary.emailSkipped = 'sin llave de correo (RESEND_API_KEY)';
  } else if (!addresses.size) {
    summary.emailSkipped = 'nadie tiene correo para avisos';
  } else {
    const from = env.EMAIL_FROM || 'FESA Gestión <avisos@fesa-gestion.cl>';
    const html = emailHtml(msg.title, msg.body, link);
    const results = await Promise.allSettled([...addresses].map(async (to) => {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject: msg.title, html, text: `${msg.title}\n\n${msg.body}\n\n${link}` }),
      });
      if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 200)}`);
    }));
    summary.emails = results.filter(r => r.status === 'fulfilled').length;
    const failed = results.find(r => r.status === 'rejected');
    if (failed) summary.emailSkipped = `error de envío: ${failed.reason?.message || failed.reason}`;
  }

  // ----- push
  if (subs.length) {
    const vapid = await getVapid(db);
    const payload = { title: msg.title, body: msg.body, url: msg.url || '/notifications', tag: msg.tag };
    await Promise.allSettled(subs.map(async (s) => {
      try {
        const status = await sendPush(s, payload, vapid);
        if (status === 404 || status === 410) { await db.del(`push_subscriptions?id=eq.${s.id}`); summary.pushFailed++; }
        else if (status >= 200 && status < 300) summary.pushSent++;
        else summary.pushFailed++;
      } catch {
        summary.pushFailed++;
      }
    }));
  }
  return summary;
}
