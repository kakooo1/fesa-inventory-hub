// Mantiene la página al día. Quien la deja abierta (sobre todo en el celular) seguía con una versión
// antigua, y al publicar cambios dejaban de existir los archivos que esa versión necesita (ej. el del PDF).

const KEY = 'fesa-actualizada-a';
const CHECK_MS = 5 * 60_000;
const IDLE_MS = 60_000;

const scriptIn = (html: string) => html.match(/\/assets\/index-[\w-]+\.js/)?.[0] ?? null;

/** No recargar si hay una ventana abierta, algo escrito, un archivo elegido o alguien usándola en este momento. */
function isBusy(lastTouch: number) {
  if (Date.now() - lastTouch < IDLE_MS) return true;
  if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return true;
  return [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')]
    .some(el => !['checkbox', 'radio', 'hidden'].includes(el.type) && el.value !== '');
}

export function startAutoUpdate() {
  if (!import.meta.env.PROD) return;
  const current = scriptIn(document.documentElement.innerHTML);
  if (!current) return;

  let newer: string | null = null;
  let lastCheck = Date.now();
  let lastTouch = Date.now();
  for (const ev of ['pointerdown', 'keydown', 'touchstart', 'scroll']) {
    window.addEventListener(ev, () => { lastTouch = Date.now(); }, { passive: true, capture: true });
  }

  const reloadIfSafe = () => {
    if (!newer || isBusy(lastTouch)) return;
    try {
      if (sessionStorage.getItem(KEY) === newer) return; // ya se intentó: no quedar recargando
      sessionStorage.setItem(KEY, newer);
    } catch { return; }
    window.location.reload();
  };

  const check = async () => {
    lastCheck = Date.now();
    try {
      const res = await fetch(`/?v=${Date.now()}`, { cache: 'no-store' });
      const latest = res.ok ? scriptIn(await res.text()) : null;
      newer = latest && latest !== current ? latest : null;
    } catch { /* sin internet: se intenta después */ }
    reloadIfSafe();
  };

  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (newer) reloadIfSafe();
    else if (Date.now() - lastCheck > CHECK_MS) check();
  }, 20_000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });

  // Dejar listo lo del comprobante desde el principio, así no depende de internet ni de la versión al entregar
  setTimeout(() => { import('jspdf').catch(() => undefined); }, 4000);
}
