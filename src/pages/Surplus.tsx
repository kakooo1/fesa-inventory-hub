import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { PackageCheck, Search } from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SurplusDialog } from '@/components/requests/SurplusDialog';
import { fmtQty } from '@/components/requests/ReturnLoanDialog';
import { useMaterialRequests, type MaterialRequestWithItems } from '@/hooks/useDatabase';
import { usePendingReturns } from '@/hooks/useSurplus';
import { requestNo } from '@/lib/requestNo';

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const who = (r: MaterialRequestWithItems) => (r as unknown as { profiles?: { name?: string } }).profiles?.name || 'Sin nombre';
const itemName = (r: MaterialRequestWithItems, id: string) => r.material_request_items?.find(i => i.id === id)?.inventory_items?.name || 'Material';

/** Bodega: recibir lo que sobró de solicitudes entregadas. */
export default function Surplus() {
  const { data: requests = [], isLoading } = useMaterialRequests('returned');
  const { data: pending = [] } = usePendingReturns();
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<MaterialRequestWithItems | null>(null);

  const waiting = requests.filter(r => pending.some(p => p.request_id === r.id));
  const found = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean);
    return [...requests]
      .sort((a, b) => (b.picked_up_at || '').localeCompare(a.picked_up_at || ''))
      .filter(r => {
        const text = plain(`${requestNo(r)} ${who(r)} ${r.task_number || ''} ${(r.material_request_items || []).map(i => i.inventory_items?.name).join(' ')}`);
        return words.every(w => text.includes(w));
      })
      .slice(0, 20);
  }, [requests, q]);

  const card = (r: MaterialRequestWithItems, detail: string, highlight = false) => (
    <article key={r.id} className={`rounded-xl border-2 p-4 flex flex-col sm:flex-row sm:items-center gap-3 ${highlight ? 'border-amber-300 bg-amber-50' : 'bg-card'}`}>
      <div className="min-w-0 flex-1">
        <p className="text-lg font-bold">N° {requestNo(r)} · {who(r)}</p>
        <p className="break-words">{detail}</p>
        {r.picked_up_at && <p className="text-sm text-muted-foreground">Entregada el {format(new Date(r.picked_up_at), "d 'de' MMMM, HH:mm", { locale: es })}</p>}
      </div>
      <Button className="gap-2 shrink-0" variant={highlight ? 'default' : 'outline'} onClick={() => setSelected(r)}>
        <PackageCheck className="h-5 w-5" /> Recibir sobrante
      </Button>
    </article>
  );

  return (
    <MainLayout>
      <PageHeader title="Recibir sobrantes" description="Materiales que se entregaron y no se ocuparon" />

      {waiting.length > 0 && (
        <section className="mb-8 space-y-3">
          <h2 className="text-xl font-bold">Avisaron que devuelven ({waiting.length})</h2>
          {waiting.map(r => card(r, pending.filter(p => p.request_id === r.id).map(p => `${fmtQty(p.declared)} de ${itemName(r, p.request_item_id)}`).join(' · '), true))}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Buscar una solicitud entregada</h2>
        <div className="relative max-w-xl">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" aria-hidden="true" />
          <Input className="pl-10" aria-label="Buscar solicitud entregada" placeholder="Nombre, N° de solicitud o material" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        {isLoading ? (
          <div className="h-28 rounded-xl bg-muted animate-pulse" />
        ) : found.length === 0 ? (
          <p className="rounded-xl border-2 border-dashed p-6 text-center text-lg">{q ? 'No encontré ninguna solicitud con eso.' : 'Todavía no hay solicitudes entregadas.'}</p>
        ) : (
          found.map(r => card(r, (r.material_request_items || []).map(i => `${fmtQty(i.quantity_approved ?? i.quantity_requested)} de ${i.inventory_items?.name || 'Material'}`).join(' · ')))
        )}
      </section>

      <SurplusDialog request={selected} open={!!selected} onOpenChange={(o) => !o && setSelected(null)} receive />
    </MainLayout>
  );
}
