// Un equipo con una versión antigua abierta pide archivos que ya no existen tras publicar cambios,
// y el sitio le responde la página de inicio en vez del archivo. En ese caso se le hace cargar la versión nueva.
const RELOAD = `
let ok = true;
try {
  const last = Number(sessionStorage.getItem('fesa-recarga') || 0);
  ok = Date.now() - last > 30000;
  if (ok) sessionStorage.setItem('fesa-recarga', String(Date.now()));
} catch (e) { ok = false; }
if (ok) { location.reload(); await new Promise(() => {}); }
throw new Error('Hay una versión nueva de la página. Ciérrala y vuelve a abrirla.');
`;

export async function onRequestGet({ request, next }) {
  const res = await next();
  const isJs = new URL(request.url).pathname.endsWith('.js');
  const missing = res.status === 404 || (res.headers.get('content-type') || '').includes('text/html');
  if (!isJs || !missing) return res;
  return new Response(RELOAD, {
    headers: { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' },
  });
}
