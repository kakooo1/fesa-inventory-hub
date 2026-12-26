import { useMemo, useState } from 'react';
import { requestNo } from '@/lib/requestNo';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { History as HistoryIcon, Search, Eye } from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { PageHeader } from '@/components/ui/page-header';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import { useLoans, useMaterialRequests, type MaterialRequestWithItems } from '@/hooks/useDatabase';
import { RequestDetailDialog } from '@/components/requests/RequestDetailDialog';
import { getReturnState } from '@/components/requests/requestReturnState';

type StatusKey = 'all' | 'pending' | 'approved' | 'ready' | 'out' | 'done' | 'rejected';

const STATUS_OPTIONS: { value: StatusKey; label: string }[] = [
  { value: 'all', label: 'Todos los estados' },
  { value: 'pending', label: 'Esperando aprobación' },
  { value: 'approved', label: 'Aprobada, en preparación' },
  { value: 'ready', label: 'Lista para retirar' },
  { value: 'out', label: 'Con herramientas por devolver' },
  { value: 'done', label: 'Entregada / devuelta' },
  { value: 'rejected', label: 'Rechazada' },
];

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const fmt = (d?: string | null) => (d ? format(new Date(d.length === 10 ? `${d}T12:00:00` : d), d.length === 10 ? 'dd/MM/yyyy' : 'dd/MM/yyyy HH:mm', { locale: es }) : '-');

/** Historial de solicitudes: cada uno ve las suyas; admin y bodeguero ven todas. */
export default function HistoryPage() {
  const { userProfile } = useAuth();
  const seesAll = (userProfile?.role === 'admin' || userProfile?.role === 'secretaria') || userProfile?.role === 'bodeguero';
  const { data: requests = [], isLoading } = useMaterialRequests(undefined, seesAll ? undefined : userProfile?.user_id);
  const { data: loans = [] } = useLoans();

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusKey>('all');
  const [person, setPerson] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selected, setSelected] = useState<MaterialRequestWithItems | null>(null);

  const loansByRequest = useMemo(() => {
    const m = new Map<string, typeof loans>();
    for (const l of loans) {
      const rid = (l as { request_id?: string | null }).request_id;
      if (rid) m.set(rid, [...(m.get(rid) || []), l]);
    }
    return m;
  }, [loans]);

  const nameOf = (r: MaterialRequestWithItems) =>
    (r as unknown as { profiles?: { name?: string } }).profiles?.name || 'Desconocido';

  const statusOf = (r: MaterialRequestWithItems): { key: StatusKey; label: string; cls: string } => {
    if (r.status === 'pending') return { key: 'pending', label: 'Esperando aprobación', cls: 'bg-slate-100 text-slate-800' };
    if (r.status === 'rejected') return { key: 'rejected', label: 'Rechazada', cls: 'bg-red-100 text-red-800' };
    if (r.status === 'approved' && !r.ready_for_pickup) return { key: 'approved', label: 'En preparación', cls: 'bg-blue-100 text-blue-800' };
    if (r.status === 'approved') return { key: 'ready', label: 'Lista para retirar', cls: 'bg-green-600 text-white' };
    const st = getReturnState(loansByRequest.get(r.id) || [], r.material_request_items || []);
    if (st.key === 'out' || st.key === 'overdue') return { key: 'out', label: st.label, cls: st.className };
    return { key: 'done', label: st.key === 'returned' ? 'Devuelta' : 'Entregada', cls: 'bg-emerald-100 text-emerald-800' };
  };

  const people = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of requests) if (r.requester_id) m.set(r.requester_id, nameOf(r));
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [requests]);

  const rows = useMemo(() => {
    const q = plain(search.trim());
    return requests
      .filter(r => {
        const created = (r.request_date || r.created_at).slice(0, 10);
        if (from && created < from) return false;
        if (to && created > to) return false;
        if (person !== 'all' && r.requester_id !== person) return false;
        if (status !== 'all' && statusOf(r).key !== status) return false;
        if (q) {
          const text = plain([
            nameOf(r),
            requestNo(r),
            r.notes || '',
            r.task_number || '',
            ...(r.material_request_items || []).map(i => i.inventory_items?.name || ''),
          ].join(' '));
          if (!text.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.request_date || b.created_at).localeCompare(a.request_date || a.created_at));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requests, search, status, person, from, to, loansByRequest]);

  const clear = () => { setSearch(''); setStatus('all'); setPerson('all'); setFrom(''); setTo(''); };

  return (
    <MainLayout>
      <PageHeader
        title="Historial de solicitudes"
        description={seesAll ? 'Todo lo que se ha pedido, de todas las personas' : 'Todo lo que has pedido'}
      />

      {/* Filtros */}
      <div className="rounded-xl border bg-card p-4 mb-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={seesAll ? 'Buscar material, persona, N° o tarea 2W…' : 'Buscar material, N° o tarea 2W…'}
            className="pl-9 h-11"
          />
        </div>
        <Select value={status} onValueChange={(v) => setStatus(v as StatusKey)}>
          <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {seesAll ? (
          <Select value={person} onValueChange={setPerson}>
            <SelectTrigger className="h-11"><SelectValue placeholder="Persona" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas las personas</SelectItem>
              {people.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : <div className="hidden lg:block" />}
        <div className="flex gap-2 items-center">
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-11" aria-label="Desde" title="Desde" />
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-11" aria-label="Hasta" title="Hasta" />
        </div>
      </div>

      <div className="flex items-center justify-between mb-2 text-sm text-muted-foreground">
        <span>{rows.length} {rows.length === 1 ? 'solicitud' : 'solicitudes'}</span>
        {(search || status !== 'all' || person !== 'all' || from || to) && (
          <Button variant="ghost" size="sm" onClick={clear}>Quitar filtros</Button>
        )}
      </div>

      {isLoading ? (
        <Skeleton className="h-64 w-full rounded-xl" />
      ) : rows.length === 0 ? (
        <div className="rounded-xl border-2 border-dashed p-10 text-center">
          <HistoryIcon className="h-10 w-10 mx-auto text-muted-foreground mb-2" />
          <p className="text-lg font-medium">No hay solicitudes que coincidan</p>
        </div>
      ) : (
        <div className="rounded-xl border bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 border-b">
              <tr>
                <th className="px-3 py-2.5 text-left font-medium">Fecha</th>
                <th className="px-3 py-2.5 text-left font-medium">N°</th>
                <th className="px-3 py-2.5 text-left font-medium">Tarea 2W</th>
                {seesAll && <th className="px-3 py-2.5 text-left font-medium">Solicitante</th>}
                <th className="px-3 py-2.5 text-left font-medium">Qué pidió</th>
                <th className="px-3 py-2.5 text-left font-medium">Estado</th>
                <th className="px-3 py-2.5 text-left font-medium">Entregada</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const st = statusOf(r);
                const items = r.material_request_items || [];
                return (
                  <tr key={r.id} className="border-b last:border-0 hover:bg-muted/30 align-top">
                    <td className="px-3 py-2.5 whitespace-nowrap">{fmt(r.request_date || r.created_at)}</td>
                    <td className="px-3 py-2.5 font-semibold">{requestNo(r)}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{r.task_number || '-'}</td>
                    {seesAll && <td className="px-3 py-2.5 whitespace-nowrap font-medium">{nameOf(r)}</td>}
                    <td className="px-3 py-2.5 min-w-[220px]">
                      {items.map(it => (
                        <div key={it.id}>
                          {it.inventory_items?.name || 'Material'} × {it.quantity_approved ?? it.quantity_requested}
                        </div>
                      ))}
                    </td>
                    <td className="px-3 py-2.5"><Badge className={st.cls}>{st.label}</Badge></td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{fmt(r.picked_up_at)}</td>
                    <td className="px-3 py-2.5 text-right">
                      <Button variant="ghost" size="sm" onClick={() => setSelected(r)} aria-label="Ver detalle" title="Ver detalle">
                        <Eye className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <RequestDetailDialog
        request={selected}
        open={!!selected}
        onOpenChange={(o) => !o && setSelected(null)}
      />
    </MainLayout>
  );
}
