import type { jsPDF } from 'jspdf';

export interface PdfToShow { blob: Blob; filename: string; title: string }

let listener: ((p: PdfToShow) => void) | null = null;

/** La ventana de vista previa (PdfPreview) se registra aquí. */
export function onPdfPreview(fn: ((p: PdfToShow) => void) | null) { listener = fn; }

/** Muestra un PDF en pantalla para verlo e imprimirlo, sin guardar ningún archivo. */
export function showPdf(doc: jsPDF, filename: string, title: string) {
  if (!listener) throw new Error('La vista previa no está disponible. Recarga la página.');
  listener({ blob: doc.output('blob'), filename, title });
}

interface PdfPage { getViewport(o: { scale: number }): { width: number; height: number }; render(o: object): { promise: Promise<void> } }
interface PdfJs {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(o: object): { promise: Promise<{ numPages: number; getPage(n: number): Promise<PdfPage>; destroy(): Promise<void> }> };
}

let loading: Promise<PdfJs> | null = null;
/** Lector de PDF (public/pdf.min.js). Se carga solo la primera vez que se abre un comprobante. */
function loadPdfJs(): Promise<PdfJs> {
  loading ??= new Promise<PdfJs>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/pdf.min.js';
    s.onload = () => {
      const lib = (window as unknown as { pdfjsLib?: PdfJs }).pdfjsLib;
      if (!lib) return reject(new Error('No se cargó el visor'));
      lib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';
      resolve(lib);
    };
    s.onerror = () => { s.remove(); reject(new Error('No se cargó el visor')); };
    document.head.appendChild(s);
  }).catch((e) => { loading = null; throw e; });
  return loading;
}

/** Convierte cada hoja en una imagen nítida (sirve igual para la pantalla y la impresora). */
export async function pdfToImages(blob: Blob): Promise<string[]> {
  const lib = await loadPdfJs();
  const pdf = await lib.getDocument({ data: await blob.arrayBuffer(), isEvalSupported: false, standardFontDataUrl: '/', useSystemFonts: false }).promise;
  const urls: string[] = [];
  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const viewport = page.getViewport({ scale: 2.5 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      const png = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/png'));
      canvas.width = canvas.height = 0; // libera memoria en celulares
      if (!png) throw new Error('No se pudo dibujar la hoja');
      urls.push(URL.createObjectURL(png));
    }
  } catch (e) {
    urls.forEach(u => URL.revokeObjectURL(u));
    throw e;
  } finally {
    pdf.destroy();
  }
  return urls;
}

/** Imprime solo las hojas indicadas, no la página que está detrás. */
export async function printImages(urls: string[], title: string) {
  document.getElementById('print-root')?.remove();
  document.getElementById('print-style')?.remove();
  const root = document.createElement('div');
  root.id = 'print-root';
  const style = document.createElement('style');
  style.id = 'print-style';
  style.textContent = `
    #print-root { display: none; }
    @media print {
      @page { size: letter portrait; margin: 0; }
      html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; overflow: visible !important; height: auto !important; }
      body > *:not(#print-root) { display: none !important; }
      #print-root { display: block !important; }
      #print-root img { display: block; width: 100%; height: auto; max-height: 100vh; object-fit: contain; break-inside: avoid; }
      #print-root img + img { break-before: page; }
    }`;
  document.head.appendChild(style);
  document.body.appendChild(root);
  await Promise.all(urls.map(async (u) => {
    const img = new Image();
    root.appendChild(img);
    await new Promise<void>((done) => {
      img.onload = img.onerror = () => done();
      setTimeout(done, 3000); // nunca dejar pegado el botón
      img.src = u;
    });
  }));
  const oldTitle = document.title;
  document.title = title;
  window.addEventListener('afterprint', () => { document.title = oldTitle; root.remove(); style.remove(); }, { once: true });
  window.print();
}
