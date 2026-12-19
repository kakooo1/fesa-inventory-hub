import { supabase } from '@/integrations/supabase/client';

/** ¿Este aparato puede recibir avisos push? */
export function pushSupported() {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

function urlB64ToUint8Array(base64: string) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const b = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function getRegistration() {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) return existing;
  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  return reg;
}

/** Suscripción de este aparato en el navegador (null si no está activado). */
export async function getDeviceSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return reg ? reg.pushManager.getSubscription() : null;
}

async function saveToServer(sub: PushSubscription) {
  const j = sub.toJSON();
  const { error } = await supabase.rpc('save_push_subscription' as never, {
    p_endpoint: sub.endpoint,
    p_p256dh: j.keys?.p256dh,
    p_auth: j.keys?.auth,
    p_ua: navigator.userAgent.slice(0, 200),
  } as never);
  if (error) throw error;
}

/** Pide permiso, suscribe este aparato y lo registra en el servidor. */
export async function enablePush(): Promise<'ok' | 'denied'> {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'denied';
  const reg = await getRegistration();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const res = await fetch('/api/push-key');
    const { publicKey } = await res.json();
    if (!publicKey) throw new Error('El servidor no entregó la llave de avisos');
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(publicKey) });
  }
  await saveToServer(sub);
  return 'ok';
}

/** Desactiva los avisos en este aparato. */
export async function disablePush() {
  const sub = await getDeviceSubscription();
  if (!sub) return;
  try { await supabase.rpc('remove_push_subscription' as never, { p_endpoint: sub.endpoint } as never); } catch { /* ignorar */ }
  await sub.unsubscribe();
}

/** Al entrar: si este aparato ya tenía avisos activados, quedan a nombre de quien entró. */
export async function syncPushForUser() {
  try {
    if (!pushSupported() || Notification.permission !== 'granted') return;
    const sub = await getDeviceSubscription();
    if (sub) await saveToServer(sub);
  } catch { /* ignorar */ }
}

/** Al salir: el aparato deja de recibir los avisos de esa persona (el próximo que entre los retoma). */
export async function detachPush() {
  try {
    const sub = await getDeviceSubscription();
    if (sub) await supabase.rpc('remove_push_subscription' as never, { p_endpoint: sub.endpoint } as never);
  } catch { /* ignorar */ }
}
