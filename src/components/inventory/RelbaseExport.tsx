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
interface ExportLog { id: string; created_at: string; created_by_name: string | null; from_at: string; to_at: string; lines: number }

const CAT_LABEL: Record<string, string> = { material: 'MATERIALES', epp: 'EPP', clothing: 'VESTUARIO', tool: 'HERRAMIENTAS' };
const toInput = (d: Date) => format(d, 'yyyy-MM-dd');

/** Planilla con lo que salió de bodega, para descontarlo en Relbase (que no se entera de las entregas hechas aquí). */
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
  const [from, setFrom] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ lines: number; products: number } | null>(null);

  useEffect(() => {
    if (from) return;
    if (last) setFrom(toInput(new Date(last.to_at)));
    else { const d = new Date(); d.setDate(1); setFrom(toInput(d)); }
  }, [last, from]);

  const generate = async () => {
    setBusy(true);
    setResult(null);
    try {
      const fromAt = new Date(`${from}T00:00:00`);
      // Si la última planilla llegó hasta una hora exacta y se parte desde ese mismo día, se continúa desde esa hora.
      const start = last && toInput(new Date(last.to_at)) === from ? new Date(last.to_at) : fromAt;
      const to = new Date();
      const { data, error } = await supabase.rpc('relbase_salidas' as never, { p_from: start.toISOString(), p_to: to.toISOString() } as never);
      if (error) throw error;
      const rows = ((data || []) as unknown as Salida[]).map(r => ({ ...r, quantity: Number(r.quantity) }));
      if (!rows.length) {
        toast.info('No hay salidas en ese período. No se generó planilla.');
        return;
      }

      const XLSX = await import('xlsx');
      const sum = new Map<string, { cat: string; product: string; qty: number; unit: string }>();
      rows.forEach(r => {
        const cat = r.subcategory || CAT_LABEL[r.category] || r.category.toUpperCase();
        const k = `${cat}|${r.product.toLowerCase()}`;
        const cur = sum.get(k) || { cat, product: r.product, qty: 0, unit: r.unit || '' };
        cur.qty += r.quantity;
        sum.set(k, cur);
      });
      const resumen = [...sum.values()]
        .sort((a, b) => a.cat.localeCompare(b.cat) || a.product.localeCompare(b.product))
        .map(r => ({ 'Categoría': r.cat, 'Producto': r.product, 'Cantidad a descontar': Math.round(r.qty * 1000) / 1000, 'Unidad': r.unit }));
      const detalle = rows.map(r => ({
        'Fecha': format(new Date(r.moved_at), 'dd-MM-yyyy HH:mm', { locale: es }),
        'Origen': r.source,
        'Referencia': r.ref || '',
        'Persona': r.person || '',
        'N° tarea 2Workers': r.task || '',
        'Categoría': r.subcategory || CAT_LABEL[r.category] || r.category,
        'Producto': r.product,
        'Cantidad': r.quantity,
        'Unidad': r.unit || '',
      }));

      const wb = XLSX.utils.book_new();
      const s1 = XLSX.utils.json_to_sheet(resumen);
      s1['!cols'] = [{ wch: 22 }, { wch: 46 }, { wch: 22 }, { wch: 10 }];
      const s2 = XLSX.utils.json_to_sheet(detalle);
      s2['!cols'] = [{ wch: 17 }, { wch: 11 }, { wch: 11 }, { wch: 24 }, { wch: 16 }, { wch: 18 }, { wch: 46 }, { wch: 10 }, { wch: 10 }];
      XLSX.utils.book_append_sheet(wb, s1, 'Salidas');
      XLSX.utils.book_append_sheet(wb, s2, 'Detalle');
      XLSX.writeFile(wb, `salidas-bodega-${format(to, 'yyyy-MM-dd')}.xlsx`);

      const { error: e2 } = await supabase.rpc('register_relbase_export' as never, {
        p_from: start.toISOString(), p_to: to.toISOString(), p_lines: resumen.length,
      } as never);
      if (e2) throw e2;
      qc.invalidateQueries({ queryKey: ['relbase-exports'] });
      setFrom('');
      setResult({ lines: rows.length, products: resumen.length });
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
        <CardTitle className="flex items-center gap-2"><FileDown className="h-5 w-5 text-amber-700" /> Planilla de salidas para Relbase</CardTitle>
        <CardDescription>
          Relbase no sabe lo que se entrega desde aquí. Este botón arma una planilla con lo que salió de bodega (materiales que no se devuelven
          y lo que no volvió de los préstamos) para que lo descuentes en Relbase. Las herramientas que vuelven completas no aparecen.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label>Desde</Label>
            <Input type="date" className="h-11 w-44" value={from} max={toInput(new Date())} onChange={e => setFrom(e.target.value)} />
          </div>
          <Button size="lg" className="h-11 gap-2" disabled={busy || !from} onClick={generate}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />} Generar planilla
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {last
            ? `Última planilla: ${format(new Date(last.created_at), "dd/MM/yyyy 'a las' HH:mm", { locale: es })}${last.created_by_name ? ` por ${last.created_by_name}` : ''}. Se parte desde ahí para no repetir salidas.`
            : 'Aún no se ha generado ninguna planilla.'}
        </p>
        {result && (
          <p className="text-sm font-medium text-green-700">Listo: {result.products} producto(s) a descontar ({result.lines} movimientos). Súbela o digítala en Relbase.</p>
        )}
      </CardContent>
    </Card>
  );
}
