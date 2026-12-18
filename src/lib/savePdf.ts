import type { jsPDF } from 'jspdf';

/**
 * Descarga un PDF de forma compatible con Chrome, Edge, Firefox y Safari (también en celular).
 * Usa un enlace real dentro de la página en vez de doc.save(), que en algunos navegadores no hace nada.
 */
export function savePdf(doc: jsPDF, filename: string) {
  const blob = doc.output('blob');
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
