import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { FileDown, Loader2 } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { supabase } from '@/integrations/supabase/client';

interface Salida {
  item_id: string;
  category: string;
  subcategory: string | null;
  product: string;
  quantity: number;
  unit: string | null;
  moved_at: string;
  source: string;
  ref: string | null;
  person: string | null;
  task: string | null;
}
interface Item {
  id: string;
  name: string;
  category: string;
  subcategory: string | null;
  available_quantity: number;
  unit: string | null;
  relbase: Record<string, unknown> | null;
}
interface ExportLog { id: string; created_at: string; created_by_name: string | null; from_at: string; to_at: string; lines: number }

const CAT_LABEL: Record<string, string> = { material: 'MATERIALES', epp: 'EPP', clothing: 'VESTUARIO', tool: 'HERRAMIENTAS' };
const toInput = (d: Date) => format(d, 'yyyy-MM-dd');
const num = (v: unknown) => (typeof v === 'number' ? v : v == null || v === '' ? 0 : Number(v) || 0);
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const hasCode = (it: Item) => !!(it.relbase && it.relbase['Código']);

async function loadItems(): Promise<Item[]> {
  const all: Item[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('inventory_items')
      .select('id, name, category, subcategory, available_quantity, unit, relbase' as never)
      .in('category', ['material', 'epp', 'clothing'] as never)
      .order('name')
      .range(from, from + 999);
    if (error) throw error;
    const rows = ((data || []) as unknown as Item[]).map(r => ({ ...r, available_quantity: Number(r.available_quantity) }));
    all.push(...rows);
    if (rows.length < 1000) break;
  }
  return all;
}

/** Arma las filas con las mismas columnas que la planilla "Stock actual" de Relbase. */
function relbaseSheet(XLSX: typeof import('xlsx'), items: Item[], today: Date) {
  const bodegas: string[] = [];
  items.forEach(it => Object.keys((it.relbase?.['Bodegas'] as Record<string, number>) || {}).forEach(b => { if (!bodegas.includes(b)) bodegas.push(b); }));
  if (!bodegas.length) bodegas.push('FESA 190');
  const header = ['Ubicación', 'Categoría', 'Tipo', 'Producto', 'Código', 'Estado', 'Código barra', 'Stock disponible', ...bodegas,
    'Costo promedio', 'Total', 'Precio neto', 'Último costo promedio'];
  const body = items.map(it => {
    const rb = it.relbase || {};
    const stock = Math.max(0, round3(it.available_quantity));
    // El stock de este sistema manda: la diferencia con lo que Relbase tenía en cada bodega se carga a la bodega principal del producto.
    const orig = { ...((rb['Bodegas'] as Record<string, number>) || {}) };
    const main = Object.keys(orig).sort((a, b) => orig[b] - orig[a])[0] || bodegas[0];
    const others = Object.entries(orig).filter(([k]) => k !== main).reduce((s, [, v]) => s + v, 0);
    const perBodega = bodegas.map(b => (b === main ? Math.max(0, round3(stock - others)) : round3(orig[b] || 0)));
    const costo = num(rb['Costo promedio']);
    return [
      rb['Ubicación'] ?? '', rb['Categoría'] ?? it.subcategory ?? '', rb['Tipo'] ?? 'Producto', it.name, rb['Código'] ?? '', rb['Estado'] ?? 'Vigente',
      rb['Código barra'] ?? null, stock, ...perBodega, costo, round3(stock * costo), num(rb['Precio neto']), num(rb['Último costo promedio']),
    ];
  });
  const aoa: unknown[][] = [[], ['Stock actual'], ['SOCIEDAD COMERCIAL FESA LTDA'], [`Fecha: ${format(today, 'dd-MM-yyyy')}`], [], header, ...body];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = header.map((h, i) => ({ wch: i === 3 ? 48 : i === 0 ? 22 : i === 1 ? 20 : 14 }));
  return ws;
}

function categorySheet(XLSX: typeof import('xlsx'), items: Item[]) {
  const m = new Map<string, { stock: number; total: number }>();
  items.forEach(it => {
    const cat = String(it.relbase?.['Categoría'] ?? it.subcategory ?? CAT_LABEL[it.category] ?? it.category);
    const cur = m.get(cat) || { stock: 0, total: 0 };
    cur.stock += it.available_quantity;
    cur.total += it.available_quantity * num(it.relbase?.['Costo promedio']);
    m.set(cat, cur);
  });
  const rows = [...m.entries()].sort((a, b) => b[1].stock - a[1].stock)
    .map(([c, v]) => [c, round3(v.stock), v.stock ? v.total / v.stock : 0, Math.round(v.total)]);
  return XLSX.utils.aoa_to_sheet([['Categoría', 'Stock disponible', 'Costo promedio', 'Total'], ...rows]);
}

/** Planilla para Relbase: stock general (todo) o solo lo que salió entre dos fechas. */
export function RelbaseExport() {
  const qc = useQueryClient();
  const { data: last } = useQuery({
    queryKey: ['relbase-exports'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('relbase_exports' as never)
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1);
      if (error) throw error;
      return ((data || []) as unknown as ExportLog[])[0] ?? null;
    },
  });
  const [mode, setMode] = useState<'general' | 'fecha'>('general');
  const [from, setFrom] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (from) return;
    if (last) setFrom(toInput(new Date(last.to_at)));
    else { const d = new Date(); d.setDate(1); setFrom(toInput(d)); }
  }, [last, from]);

  const generate = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const XLSX = await import('xlsx');
      const today = new Date();
      const items = await loadItems();
      const wb = XLSX.utils.book_new();
      const sinCodigo = (list: Item[]) => XLSX.utils.json_to_sheet(
        list.filter(i => !hasCode(i)).map(i => ({ 'Producto': i.name, 'Categoría': i.subcategory || CAT_LABEL[i.category] || i.category, 'Stock': i.available_quantity, 'Nota': 'Creado en este sistema: Relbase no lo conoce, créalo allá primero' })));

      if (mode === 'general') {
        const withCode = items.filter(hasCode);
        if (!withCode.length) {
          toast.error('Aún no hay productos con código de Relbase. Sube primero la planilla "Stock actual" de Relbase.');
          return;
        }
        XLSX.utils.book_append_sheet(wb, relbaseSheet(XLSX, withCode, today), 'Stock actual');
        XLSX.utils.book_append_sheet(wb, categorySheet(XLSX, withCode), 'Stock por categoría');
        const nc = items.filter(i => !hasCode(i));
        if (nc.length) XLSX.utils.book_append_sheet(wb, sinCodigo(items), 'Sin código');
        XLSX.writeFile(wb, `stock-actual-${format(today, 'yyyy-MM-dd')}.xlsx`);
        setMsg(`Listo: ${withCode.length} productos con el formato de Relbase${nc.length ? `. ${nc.length} producto(s) creados aquí no tienen código y quedaron en la hoja "Sin código".` : '.'}`);
        toast.success('Planilla descargada');
        return;
      }

      // Por fecha: solo lo que salió
      const fromAt = new Date(`${from}T00:00:00`);
      const start = last && toInput(new Date(last.to_at)) === from ? new Date(last.to_at) : fromAt;
      const { data, error } = await supabase.rpc('relbase_salidas' as never, { p_from: start.toISOString(), p_to: today.toISOString() } as never);
      if (error) throw error;
      const rows = ((data || []) as unknown as Salida[]).map(r => ({ ...r, quantity: Number(r.quantity) }));
      if (!rows.length) { toast.info('No hay salidas en ese período. No se generó planilla.'); return; }

      const byItem = new Map(items.map(i => [i.id, i]));
      const sum = new Map<string, { it: Item | undefined; r: Salida; qty: number }>();
      rows.forEach(r => { const cur = sum.get(r.item_id) || { it: byItem.get(r.item_id), r, qty: 0 }; cur.qty += r.quantity; sum.set(r.item_id, cur); });
      const affected = [...sum.values()].map(v => v.it).filter((i): i is Item => !!i);

      XLSX.utils.book_append_sheet(wb, relbaseSheet(XLSX, affected.filter(hasCode), today), 'Stock actual');
      const resumen = [...sum.values()].map(v => ({
        'Código': (v.it?.relbase?.['Código'] as string) || 'SIN CÓDIGO',
        'Producto': v.r.product,
        'Categoría': String(v.it?.relbase?.['Categoría'] ?? v.r.subcategory ?? CAT_LABEL[v.r.category] ?? v.r.category),
        'Cantidad que salió (negativo = volvió)': round3(v.qty),
        'Unidad': v.r.unit || '',
        'Stock que debe quedar en Relbase': v.it ? round3(v.it.available_quantity) : '',
      })).sort((a, b) => a['Categoría'].localeCompare(b['Categoría']) || a['Producto'].localeCompare(b['Producto']));
      const s2 = XLSX.utils.json_to_sheet(resumen);
      s2['!cols'] = [{ wch: 14 }, { wch: 48 }, { wch: 20 }, { wch: 36 }, { wch: 10 }, { wch: 30 }];
      XLSX.utils.book_append_sheet(wb, s2, 'Salidas');
      const s3 = XLSX.utils.json_to_sheet(rows.map(r => ({
        'Fecha': format(new Date(r.moved_at), 'dd-MM-yyyy HH:mm', { locale: es }), 'Origen': r.source, 'Referencia': r.ref || '', 'Persona': r.person || '',
        'N° tarea 2Workers': r.task || '', 'Código': (byItem.get(r.item_id)?.relbase?.['Código'] as string) || 'SIN CÓDIGO', 'Producto': r.product, 'Cantidad': r.quantity, 'Unidad': r.unit || '',
      })));
      s3['!cols'] = [{ wch: 17 }, { wch: 11 }, { wch: 11 }, { wch: 24 }, { wch: 16 }, { wch: 14 }, { wch: 48 }, { wch: 10 }, { wch: 10 }];
      XLSX.utils.book_append_sheet(wb, s3, 'Detalle');
      const nc = affected.filter(i => !hasCode(i));
      if (nc.length) XLSX.utils.book_append_sheet(wb, sinCodigo(nc), 'Sin código');
      XLSX.writeFile(wb, `salidas-bodega-${format(today, 'yyyy-MM-dd')}.xlsx`);

      const { error: e2 } = await supabase.rpc('register_relbase_export' as never, { p_from: start.toISOString(), p_to: today.toISOString(), p_lines: resumen.length } as never);
      if (e2) throw e2;
      qc.invalidateQueries({ queryKey: ['relbase-exports'] });
      setFrom('');
      setMsg(`Listo: ${resumen.length} producto(s) con salidas (${rows.length} movimientos).${nc.length ? ` ${nc.length} no tienen código de Relbase (hoja "Sin código").` : ''}`);
      toast.success('Planilla descargada');
    } catch (e) {
      toast.error('No se pudo generar: ' + ((e as { message?: string })?.message || 'error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="border-2 border-amber-300/60 mb-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><FileDown className="h-5 w-5 text-amber-700" /> Planilla para Relbase</CardTitle>
        <CardDescription>
          Relbase no se entera de lo que se entrega desde aquí. Descarga la planilla con el mismo formato de "Stock actual" de Relbase.
          Los códigos salen de la última planilla de Relbase que subiste.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid sm:grid-cols-2 gap-2">
          <button type="button" onClick={() => setMode('general')}
            className={`rounded-lg border-2 p-3 text-left ${mode === 'general' ? 'border-primary bg-primary/5' : 'border-border'}`}>
            <p className="font-semibold">Stock general</p>
            <p className="text-xs text-muted-foreground">Todo el stock actual de bodega, sin fechas.</p>
          </button>
          <button type="button" onClick={() => setMode('fecha')}
            className={`rounded-lg border-2 p-3 text-left ${mode === 'fecha' ? 'border-primary bg-primary/5' : 'border-border'}`}>
            <p className="font-semibold">Por fecha</p>
            <p className="text-xs text-muted-foreground">Solo lo que salió desde la última planilla.</p>
          </button>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {mode === 'fecha' && (
            <div className="space-y-1.5">
              <Label>Desde</Label>
              <Input type="date" className="h-11 w-44" value={from} max={toInput(new Date())} onChange={e => setFrom(e.target.value)} />
            </div>
          )}
          <Button size="lg" className="h-11 gap-2" disabled={busy || (mode === 'fecha' && !from)} onClick={generate}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />} Generar planilla
          </Button>
        </div>
        {mode === 'fecha' && (
          <p className="text-xs text-muted-foreground">
            {last
              ? `Última planilla por fecha: ${format(new Date(last.created_at), "dd/MM/yyyy 'a las' HH:mm", { locale: es })}${last.created_by_name ? ` por ${last.created_by_name}` : ''}. Se parte desde ahí para no repetir salidas.`
              : 'Aún no se ha generado ninguna planilla por fecha.'}
          </p>
        )}
        {msg && <p className="text-sm font-medium text-green-700">{msg}</p>}
      </CardContent>
    </Card>
  );
}
