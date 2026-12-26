import { useEffect, useRef, useState } from 'react';
import { Download, Loader2, Printer } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { onPdfPreview, pdfToImages, printImages, type PdfToShow } from '@/lib/pdfPreview';
import { saveBlob } from '@/lib/savePdf';

/** Ventana para ver e imprimir comprobantes. No guarda archivos, salvo que se pulse "Guardar". */
export function PdfPreview() {
  const [pdf, setPdf] = useState<PdfToShow | null>(null);
  const [pages, setPages] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [zoom, setZoom] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => { onPdfPreview(setPdf); return () => onPdfPreview(null); }, []);

  useEffect(() => {
    if (!pdf) return;
    let alive = true;
    let made: string[] = [];
    setPages([]);
    setFailed(false);
    setZoom(false);
    pdfToImages(pdf.blob).then(
      (urls) => { made = urls; if (alive) setPages(urls); else urls.forEach(u => URL.revokeObjectURL(u)); },
      (e) => { console.error('Vista previa:', e); if (alive) setFailed(true); }
    );
    return () => { alive = false; made.forEach(u => URL.revokeObjectURL(u)); };
  }, [pdf]);

  const print = async () => {
    if (!pdf) return;
    setPrinting(true);
    try { await printImages(pages, pdf.filename.replace(/\.pdf$/i, '')); } finally { setPrinting(false); }
  };

  return (
    <Dialog open={!!pdf} onOpenChange={(o) => !o && setPdf(null)}>
      <DialogContent
        className="w-[96vw] max-w-3xl h-[94dvh] p-0 gap-0 flex flex-col overflow-hidden"
        onOpenAutoFocus={(e) => { e.preventDefault(); scroller.current?.focus(); }}
      >
        <DialogHeader className="px-4 pt-4 pb-3 pr-12 border-b text-left">
          <DialogTitle className="text-xl">{pdf?.title}</DialogTitle>
          <DialogDescription className="text-base">Toca la hoja para agrandarla. No se guarda en el equipo.</DialogDescription>
        </DialogHeader>
        <div ref={scroller} tabIndex={0} aria-label="Vista previa" className="flex-1 min-h-0 overflow-auto bg-slate-200 p-2 sm:p-4 space-y-3 outline-none">
          {failed ? (
            <p className="rounded-lg bg-white p-6 text-center text-lg" role="alert">No se pudo mostrar aquí. Revisa internet y vuelve a abrirlo, o pulsa “Guardar”.</p>
          ) : pages.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-16" role="status">
              <Loader2 className="h-10 w-10 animate-spin text-primary" aria-hidden="true" />
              <p className="text-lg">Preparando…</p>
            </div>
          ) : (
            pages.map((u, i) => (
              <button key={u} type="button" onClick={() => setZoom(z => !z)} aria-label={zoom ? 'Achicar la hoja' : 'Agrandar la hoja'}
                className={`mx-auto block ${zoom ? 'w-[200%] cursor-zoom-out' : 'w-full max-w-2xl cursor-zoom-in'}`}>
                <img src={u} alt={`${pdf?.title}, hoja ${i + 1} de ${pages.length}`} className="block w-full bg-white shadow" />
              </button>
            ))
          )}
        </div>
        <div className="border-t p-3 flex flex-wrap items-center gap-2">
          <Button size="lg" className="flex-1 min-w-[160px] gap-2" onClick={print} disabled={!pages.length || printing}>
            <Printer className="h-6 w-6" /> Imprimir
          </Button>
          <Button size="lg" variant="outline" className="flex-1 min-w-[120px]" onClick={() => setPdf(null)}>Cerrar</Button>
          <Button variant="ghost" className="gap-2 text-muted-foreground" onClick={() => pdf && saveBlob(pdf.blob, pdf.filename)}>
            <Download className="h-5 w-5" /> Guardar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
