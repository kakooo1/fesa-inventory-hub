import { useMemo, useRef, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, Loader2, RefreshCw, Upload, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { NumberInput } from '@/components/ui/number-input';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { supabase } from '@/integrations/supabase/client';

type Target = 'material' | 'epp' | 'clothing' | 'tool';

interface ParsedRow {
  name: string;
  quantity: number;
  /** La planilla no trae la cantidad (o puso el precio en su lugar): se usa la que ya hay, o 1. */
  noQty?: boolean;
  subcategory: string;
  /** Datos de Relbase que aquí no se manejan (código, ubicación, tipo, costos…) */
  relbase?: Record<string, string | number | Record<string, number>>;
}

interface Group {
  subcategory: string;
  target: Target;
  rows: ParsedRow[];
  enabled: boolean;
}

interface Existing { name: string; category: string; available_quantity: number }

const TARGET_LABEL: Record<Target, string> = { material: 'Materiales', epp: 'EPP', clothing: 'Ropa', tool: 'Herramientas' };

/** Nadie tiene mil herramientas iguales: un número así en "Stock" es el precio. */
const TOOL_PRICE_FROM = 1000;
/** Con una planilla más antigua que esto, el stock de los materiales ya cambió. */
const OLD_DAYS = 2;

/** Categorías de Relbase que no son productos de bodega (personas, horas hombre, vehículos…). */
const OFF_BY_DEFAULT = new Set(['PERSONAL FESA', 'VEHICULOS FESA', 'PROVEEDORES', 'COMBUSTIBLE']);

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
const nameKey = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

function targetFor(sub: string): Target {
  const s = norm(sub);
  if (s === 'EPP') return 'epp';
  if (s === 'VESTUARIO' || s === 'ROPA') return 'clothing';
  if (s.startsWith('HERRAMIENTA')) return 'tool';
  return 'material';
}

function fmt(n: number) {
  return n.toLocaleString('es-CL', { maximumFractionDigits: 3 });
}

/**
 * Lee la planilla "Stock actual" que exporta Relbase.
 * Solo usa las columnas Categoría, Producto y Stock disponible; el resto se ignora.
 */
async function parseRelbase(file: File): Promise<{ rows: ParsedRow[]; date: Date | null }> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const sheetName = wb.SheetNames.find(n => norm(n) === 'STOCK ACTUAL') || wb.SheetNames[0];
  const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], { header: 1, defval: null, raw: true });

  const headerIdx = grid.findIndex(r => Array.isArray(r) && r.some(c => typeof c === 'string' && norm(c) === 'PRODUCTO'));
  if (headerIdx < 0) throw new Error('No encontré la columna "Producto". ¿Es la planilla "Stock actual" de Relbase?');
  const header = (grid[headerIdx] as unknown[]).map(c => (typeof c === 'string' ? norm(c) : ''));
  const col = (name: string) => header.indexOf(name);
  const iProd = col('PRODUCTO');
  const iCat = col('CATEGORIA');
  let iQty = col('STOCK DISPONIBLE');
  if (iQty < 0) iQty = header.findIndex(h => h.startsWith('STOCK') || h === 'CANTIDAD');

  // Columnas de Relbase que se guardan tal cual para poder armar planillas que Relbase entienda.
  const KEEP = new Set(['UBICACION', 'TIPO', 'CODIGO', 'ESTADO', 'CODIGO BARRA', 'COSTO PROMEDIO', 'PRECIO NETO', 'ULTIMO COSTO PROMEDIO']);
  const rawHeader = grid[headerIdx] as unknown[];
  const keepCols = header
    .map((h, i) => ({ h, i }))
    .filter(c => KEEP.has(c.h) && typeof rawHeader[c.i] === 'string')
    .map(c => ({ key: String(rawHeader[c.i]).trim(), i: c.i }));

  const iCosto = header.indexOf('COSTO PROMEDIO');
  const bodegaCols = iCosto > iQty
    ? header.map((h, i) => ({ h, i })).filter(c => c.i > iQty && c.i < iCosto && typeof rawHeader[c.i] === 'string')
        .map(c => ({ key: String(rawHeader[c.i]), i: c.i }))
    : [];

  // "Fecha: 20-10-2026" sobre la tabla
  const dm = grid.slice(0, headerIdx).flat().map(c => String(c ?? '').match(/(\d{2})-(\d{2})-(\d{4})/)).find(Boolean);
  const date = dm ? new Date(Number(dm[3]), Number(dm[2]) - 1, Number(dm[1])) : null;

  const out: ParsedRow[] = [];
  for (const r of grid.slice(headerIdx + 1)) {
    if (!Array.isArray(r)) continue;
    const name = r[iProd] == null ? '' : String(r[iProd]).replace(/\s+/g, ' ').trim();
    if (!name) continue;
    const subcategory = iCat >= 0 && r[iCat] != null ? String(r[iCat]).trim() : '';
    const isTool = targetFor(subcategory) === 'tool';
    if (iQty < 0 && !isTool) continue; // sin cantidad solo se pueden cargar herramientas
    const raw = iQty < 0 ? null : r[iQty];
    const q = typeof raw === 'number' ? raw : parseFloat(String(raw ?? '0').replace(/\./g, '').replace(',', '.'));
    const relbase: Record<string, string | number | Record<string, number>> = {};
    for (const c of keepCols) {
      const v = r[c.i];
      if (v != null && String(v).trim() !== '') relbase[c.key] = typeof v === 'number' ? v : String(v);
    }
    // Stock por bodega (una columna por bodega entre "Stock disponible" y "Costo promedio")
    const bodegas: Record<string, number> = {};
    for (const b of bodegaCols) {
      const v = r[b.i];
      if (typeof v === 'number' && v !== 0) bodegas[b.key] = v;
    }
    if (Object.keys(bodegas).length) relbase['Bodegas'] = bodegas;
    const noQty = isTool && (raw == null || raw === '' || isNaN(q) || q >= TOOL_PRICE_FROM);
    if (noQty && q >= TOOL_PRICE_FROM) relbase['Valor referencia'] = q;
    out.push({
      name,
      relbase: Object.keys(relbase).length ? relbase : undefined,
      quantity: noQty ? 1 : Math.max(0, Math.round((isNaN(q) ? 0 : q) * 1000) / 1000),
      noQty,
      subcategory,
    });
  }
  if (!out.length) throw new Error(iQty < 0 ? 'No encontré la columna "Stock disponible".' : 'La planilla no tiene productos.');
  return { rows: out, date };
}

export function RelbaseImport() {
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [existing, setExisting] = useState<Map<string, number>>(new Map());
  const [oldDate, setOldDate] = useState<Date | null>(null);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<{ created: number; updated: number; unchanged: number } | null>(null);

  const reset = () => { setGroups(null); setFileName(''); setDone(null); if (inputRef.current) inputRef.current.value = ''; };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setReading(true);
    setDone(null);
    try {
      const { rows, date } = await parseRelbase(file);
      const old = !!date && Date.now() - date.getTime() > (OLD_DAYS + 1) * 86400000;
      const bySub = new Map<string, ParsedRow[]>();
      rows.forEach(r => {
        const k = r.subcategory || 'SIN CATEGORÍA';
        bySub.set(k, [...(bySub.get(k) || []), r]);
      });
      const gs: Group[] = [...bySub.entries()]
        .map(([sub, rs]) => ({ subcategory: sub, target: targetFor(sub), rows: rs, enabled: !OFF_BY_DEFAULT.has(norm(sub)) && (!old || targetFor(sub) === 'tool') }))
        .sort((a, b) => b.rows.length - a.rows.length);

      const { data, error } = await supabase
        .from('inventory_items')
        .select('name, category, available_quantity')
        .in('category', [...new Set(gs.map(g => g.target))] as never);
      if (error) throw error;
      const m = new Map<string, number>();
      (data as Existing[] | null || []).forEach(it => m.set(`${it.category}|${nameKey(it.name)}`, Number(it.available_quantity)));

      // Herramientas sin cantidad en la planilla: se mantiene la que ya está cargada
      gs.forEach(g => g.rows.forEach(r => {
        if (r.noQty) r.quantity = m.get(`${g.target}|${nameKey(r.name)}`) ?? 1;
      }));

      setExisting(m);
      setOldDate(old ? date : null);
      setGroups(gs);
      setFileName(file.name);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo leer la planilla');
      reset();
    } finally {
      setReading(false);
      if (inputRef.current) inputRef.current.value = ''; // permite volver a subir el mismo archivo
    }
  };

  const summary = useMemo(() => {
    const s = { nuevos: 0, cambian: 0, iguales: 0, total: 0 };
    groups?.filter(g => g.enabled).forEach(g => g.rows.forEach(r => {
      s.total++;
      const prev = existing.get(`${g.target}|${nameKey(r.name)}`);
      if (prev === undefined) s.nuevos++;
      else if (prev !== r.quantity) s.cambian++;
      else s.iguales++;
    }));
    return s;
  }, [groups, existing]);

  const setQty = (sub: string, name: string, n: number) => {
    setGroups(gs => gs!.map(g => (g.subcategory !== sub ? g : { ...g, rows: g.rows.map(r => (r.name === name ? { ...r, quantity: n } : r)) })));
  };
  const toolsNoQty = groups?.some(g => g.enabled && g.rows.some(r => r.noQty)) ?? false;

  const apply = async () => {
    if (!groups) return;
    const rows = groups.filter(g => g.enabled).flatMap(g => g.rows.map(({ noQty: _n, ...r }) => ({ ...r, category: g.target })));
    if (!rows.length) return;
    const blank = rows.find(r => !Number.isFinite(r.quantity));
    if (blank) { toast.error(`Falta la cantidad de ${blank.name}`); return; }
    setSaving(true);
    try {
      const total = { created: 0, updated: 0, unchanged: 0 };
      for (let i = 0; i < rows.length; i += 250) {
        const { data, error } = await supabase.rpc('import_relbase_stock' as never, { p_rows: rows.slice(i, i + 250) } as never);
        if (error) throw error;
        const d = data as unknown as typeof total;
        total.created += d.created; total.updated += d.updated; total.unchanged += d.unchanged;
      }
      setDone(total);
      setGroups(null);
      await qc.invalidateQueries({ queryKey: ['inventory-items'] });
      await qc.invalidateQueries({ queryKey: ['stock-history'] });
      toast.success('Stock actualizado desde Relbase');
    } catch (err) {
      toast.error('Error al cargar: ' + (err instanceof Error ? err.message : (err as { message?: string })?.message || ''));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="border-2 border-primary/30 mb-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><FileSpreadsheet className="h-5 w-5 text-green-700" /> Cargar planilla de Relbase</CardTitle>
        <CardDescription>
          Sube el Excel <strong>“Stock actual”</strong> tal como lo descargas de Relbase (Bodega FESA o EPP y Vestuario).
          Se toma solo <strong>Categoría, Producto y Stock disponible</strong>. Si el producto ya existe se actualiza su stock; si no, se crea. Lo que diga <strong>HERRAMIENTAS</strong> entra a Herramientas.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <input ref={inputRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={onFile} />

        {!groups && (
          <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
            <Button size="lg" className="h-12 gap-2" disabled={reading || saving} onClick={() => inputRef.current?.click()}>
              {reading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
              {reading ? 'Leyendo planilla…' : 'Subir planilla de Relbase'}
            </Button>
            {done && (
              <p className="text-sm flex items-center gap-2 text-green-700">
                <CheckCircle2 className="h-5 w-5" />
                Listo: {done.created} nuevos, {done.updated} actualizados, {done.unchanged} sin cambios.
              </p>
            )}
          </div>
        )}

        {groups && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm"><strong>{fileName}</strong> — marca las categorías que quieres cargar:</p>
              <Button variant="ghost" size="sm" onClick={reset} disabled={saving}><X className="h-4 w-4" /></Button>
            </div>

            {oldDate && (
              <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-base text-amber-900" role="alert">
                <strong>Esta planilla es del {oldDate.toLocaleDateString('es-CL')}.</strong> Los materiales quedaron sin marcar para no volver a un stock antiguo.
                Márcalos solo si estás seguro.
              </p>
            )}
            {toolsNoQty && (
              <p className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-base text-blue-900">
                Las herramientas vienen sin cantidad (el número de la planilla es el precio). Revisa abajo cuántas hay de cada una en bodega.
              </p>
            )}

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {groups.map((g, i) => (
                <label
                  key={g.subcategory}
                  className={cn('flex items-center gap-3 rounded-lg border p-3 cursor-pointer', g.enabled ? 'border-primary bg-primary/5' : 'opacity-60')}
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={g.enabled}
                    onChange={() => setGroups(gs => gs!.map((x, j) => (j === i ? { ...x, enabled: !x.enabled } : x)))}
                  />
                  <div className="min-w-0">
                    <p className="font-medium text-sm truncate">{g.subcategory}</p>
                    <p className="text-xs text-muted-foreground">{g.rows.length} productos → {TARGET_LABEL[g.target]}</p>
                  </div>
                </label>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-green-50 border border-green-200 p-3"><p className="text-2xl font-bold">{summary.nuevos}</p><p className="text-xs">nuevos</p></div>
              <div className="rounded-lg bg-blue-50 border border-blue-200 p-3"><p className="text-2xl font-bold">{summary.cambian}</p><p className="text-xs">cambian de stock</p></div>
              <div className="rounded-lg bg-muted p-3"><p className="text-2xl font-bold">{summary.iguales}</p><p className="text-xs">sin cambios</p></div>
            </div>

            <details className="text-sm" open={toolsNoQty || undefined}>
              <summary className="cursor-pointer text-muted-foreground">Ver productos</summary>
              <div className="max-h-72 overflow-auto mt-2 border rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-muted sticky top-0"><tr><th className="text-left p-2">Producto</th><th className="text-left p-2">Categoría</th><th className="text-right p-2">Antes</th><th className="text-right p-2">Ahora</th></tr></thead>
                  <tbody>
                    {groups.filter(g => g.enabled).flatMap(g => g.rows.map(r => {
                      const prev = existing.get(`${g.target}|${nameKey(r.name)}`);
                      return (
                        <tr key={g.target + r.name} className="border-t">
                          <td className="p-2">{r.name}</td>
                          <td className="p-2 text-muted-foreground">{g.subcategory}</td>
                          <td className="p-2 text-right">{prev === undefined ? <span className="text-green-700">nuevo</span> : fmt(prev)}</td>
                          <td className={cn('p-2 text-right font-medium', prev !== undefined && prev !== r.quantity && 'text-blue-700')}>
                            {g.target === 'tool' ? (
                              <NumberInput aria-label={`Cantidad de ${r.name}`} value={r.quantity}
                                onChange={(n) => setQty(g.subcategory, r.name, n)}
                                className="w-20 h-10 ml-auto px-2 text-right text-base" />
                            ) : fmt(r.quantity)}
                          </td>
                        </tr>
                      );
                    }))}
                  </tbody>
                </table>
              </div>
            </details>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <Button variant="outline" className="h-11" onClick={reset} disabled={saving}>Cancelar</Button>
              <Button className="h-11 gap-2" onClick={apply} disabled={saving || summary.total === 0}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Cargar y actualizar {summary.total} productos
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
