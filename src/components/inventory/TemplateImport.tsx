import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { supabase } from '@/integrations/supabase/client';

export type TemplateCategory = 'tool' | 'material' | 'clothing' | 'epp';

interface Row {
  name: string;
  category: TemplateCategory;
  quantity?: number;
  unit?: string;
  min_stock?: number;
  location?: string;
  description?: string;
}
interface Preview { file: string; rows: (Row & { prev?: number })[]; problems: string[] }

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
const nameKey = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const fmt = (n: number) => n.toLocaleString('es-CL', { maximumFractionDigits: 3 });
const CATS: Record<string, TemplateCategory> = {
  HERRAMIENTA: 'tool', HERRAMIENTAS: 'tool', MATERIAL: 'material', MATERIALES: 'material',
  ROPA: 'clothing', VESTUARIO: 'clothing', EPP: 'epp',
};

/** 2.5, "2,5" y "1.500,25" valen; undefined = celda vacía; NaN = no es un número. */
function readNumber(v: unknown): number | undefined {
  if (v == null || String(v).trim() === '') return undefined;
  if (typeof v === 'number') return Math.round(v * 1000) / 1000;
  let s = String(v).trim();
  if (s.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? Math.round(Number(s) * 1000) / 1000 : NaN;
}

async function readTemplate(file: File, type: TemplateCategory): Promise<Preview> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]], { defval: null });
  const rows: Preview['rows'] = [];
  const problems: string[] = [];
  const seen = new Map<string, number>();
  let hasName = false;

  raw.forEach((r0, i) => {
    const line = i + 2;
    const r = new Map(Object.entries(r0).map(([k, v]) => [norm(k), v]));
    hasName ||= r.has('NOMBRE');
    const text = (k: string) => (r.get(k) == null ? undefined : String(r.get(k)).replace(/\s+/g, ' ').trim() || undefined);
    if (![...r.values()].some(v => v != null && String(v).trim() !== '')) return;
    const name = text('NOMBRE');
    if (!name) { problems.push(`Fila ${line}: falta el nombre.`); return; }
    const quantity = readNumber(r.get('CANTIDAD'));
    const min = readNumber(r.get('STOCK MINIMO'));
    if (quantity !== undefined && !(quantity >= 0)) { problems.push(`Fila ${line} (${name}): la cantidad no es válida.`); return; }
    if (min !== undefined && !(min >= 0)) { problems.push(`Fila ${line} (${name}): el stock mínimo no es válido.`); return; }
    const category = CATS[norm(text('CATEGORIA') || '')] || type;
    const key = `${category}|${nameKey(name)}`;
    if (seen.has(key)) { problems.push(`Fila ${line} (${name}): está repetido, ya viene en la fila ${seen.get(key)}. Se toma solo la primera.`); return; }
    seen.set(key, line);
    rows.push({ name, category, quantity, unit: text('UNIDAD'), min_stock: min === undefined ? undefined : Math.round(min), location: text('UBICACION'), description: text('DESCRIPCION') });
  });
  if (!hasName) throw new Error('No encontré la columna "Nombre". Usa la plantilla de abajo; si es una planilla de Relbase, súbela arriba.');
  if (!rows.length && !problems.length) throw new Error('La plantilla no tiene productos.');

  // Lo que ya está cargado
  const existing = new Map<string, number>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('inventory_items').select('name, category, available_quantity')
      .in('category', [...new Set(rows.map(r => r.category))] as never).order('id').range(from, from + 999);
    if (error) throw error;
    (data || []).forEach(it => existing.set(`${it.category}|${nameKey(it.name)}`, Number(it.available_quantity)));
    if ((data || []).length < 1000) break;
  }
  rows.forEach(r => { r.prev = existing.get(`${r.category}|${nameKey(r.name)}`); });
  return { file: file.name, rows, problems };
}

/** Sube una plantilla individual: muestra qué va a pasar y recién ahí guarda. Lo que ya existe se actualiza, no se duplica. */
export function TemplateImport({ type }: { type: TemplateCategory }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ created: number; updated: number; unchanged: number } | null>(null);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setDone(null);
    try { setPreview(await readTemplate(file, type)); }
    catch (err) { toast.error((err as { message?: string })?.message || 'No se pudo leer la plantilla'); }
    finally { setBusy(false); if (input.current) input.current.value = ''; }
  };

  const save = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('import_template_items' as never, {
        p_rows: preview.rows.map(({ prev: _p, ...r }) => r),
      } as never);
      if (error) throw error;
      setDone(data as unknown as typeof done);
      setPreview(null);
      await qc.invalidateQueries({ queryKey: ['inventory-items'] });
      await qc.invalidateQueries({ queryKey: ['stock-history'] });
      toast.success('Plantilla cargada');
    } catch (err) {
      toast.error('No se cargó nada: ' + ((err as { message?: string })?.message || 'error'));
    } finally { setBusy(false); }
  };

  const news = preview?.rows.filter(r => r.prev === undefined).length ?? 0;

  return (
    <div className="space-y-4">
      <input ref={input} type="file" accept=".xlsx,.xls" className="hidden" onChange={onFile} data-testid={`plantilla-${type}`} />
      {!preview ? (
        <div className="border-2 border-dashed rounded-lg p-8 text-center space-y-4">
          <p className="text-lg font-semibold">Selecciona la plantilla en Excel</p>
          <p className="text-base text-muted-foreground">Si el producto ya existe se actualiza su stock; si no, se crea. Antes de guardar verás un resumen.</p>
          <Button size="lg" className="h-12 gap-2" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
            {busy ? 'Leyendo…' : 'Seleccionar archivo'}
          </Button>
          {done && (
            <p className="flex items-center justify-center gap-2 text-base text-green-700" role="status">
              <CheckCircle2 className="h-5 w-5" /> Listo: {done.created} nuevos, {done.updated} actualizados, {done.unchanged} sin cambios.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-base"><strong>{preview.file}</strong>: {news} nuevos y {preview.rows.length - news} que ya existen. Revisa antes de guardar.</p>
          {preview.problems.length > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-base text-amber-900" role="alert">
              <p className="font-semibold">Estas filas no se van a cargar:</p>
              <ul className="list-disc pl-5 max-h-40 overflow-auto">{preview.problems.map(p => <li key={p}>{p}</li>)}</ul>
            </div>
          )}
          {preview.rows.length > 0 && (
            <div className="max-h-80 overflow-auto border rounded-lg">
              <table className="w-full text-sm">
                <thead className="bg-muted sticky top-0"><tr><th className="text-left p-2">Producto</th><th className="text-right p-2">Antes</th><th className="text-right p-2">Ahora</th></tr></thead>
                <tbody>
                  {preview.rows.map(r => {
                    const now = r.quantity ?? r.prev ?? 0;
                    return (
                      <tr key={r.category + r.name} className="border-t">
                        <td className="p-2">{r.name}</td>
                        <td className="p-2 text-right">{r.prev === undefined ? <span className="text-green-700 font-medium">nuevo</span> : fmt(r.prev)}</td>
                        <td className={cn('p-2 text-right font-semibold', r.prev !== undefined && r.prev !== now && 'text-blue-700')}>{fmt(now)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button variant="outline" className="h-12" disabled={busy} onClick={() => setPreview(null)}>Cancelar</Button>
            <Button className="h-12 gap-2" disabled={busy || !preview.rows.length} onClick={save}>
              {busy && <Loader2 className="h-5 w-5 animate-spin" />} Guardar {preview.rows.length} productos
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
