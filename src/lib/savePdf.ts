/**
 * Guarda un archivo en el equipo (Chrome, Edge, Firefox y Safari, también en celular).
 * Usa un enlace real dentro de la página, porque otras formas no hacen nada en algunos navegadores.
 */
export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
