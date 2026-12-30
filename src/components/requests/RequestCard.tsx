import type { ReactNode } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { AlertTriangle, CalendarClock, Eye } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { MaterialRequestWithItems } from '@/hooks/useDatabase';
import { requestNo } from '@/lib/requestNo';
import { isRefrigerant } from '@/lib/refrigerant';
import { fmtQty } from './ReturnLoanDialog';
import { getReturnState, type LoanLike } from './requestReturnState';

export const requesterName = (r: MaterialRequestWithItems) =>
  (r as { profiles?: { name?: string } | null }).profiles?.name?.trim() || 'Sin nombre';

const ymd = (d: Date) => d.toLocaleDateString('en-CA');

/** "Para hoy", "Para mañana", "Para el lunes 4 de enero" o "Era para el…" si ya pasó y no se entrega. */
function neededText(r: MaterialRequestWithItems): { text: string; urgent: boolean } | null {
  if (!r.needed_by) return null;
  const day = format(new Date(`${r.needed_by}T12:00:00`), "EEEE d 'de' MMMM", { locale: es });
  const open = r.status === 'pending' || r.status === 'approved';
  const now = new Date();
  if (!open) return { text: `Era para el ${day}`, urgent: false };
  if (r.needed_by < ymd(now)) return { text: `Atrasada: era para el ${day}`, urgent: true };
  if (r.needed_by === ymd(now)) return { text: 'Lo necesita hoy', urgent: true };
  if (r.needed_by === ymd(new Date(now.getTime() + 86400000))) return { text: 'Lo necesita mañana', urgent: false };
  return { text: `Lo necesita el ${day}`, urgent: false };
}

/** En qué va, en palabras simples. */
export function statusText(r: MaterialRequestWithItems, loans: LoanLike[]): { label: string; className: string } {
  if (r.status === 'pending') return { label: 'Esperando que el jefe la apruebe', className: 'bg-amber-100 text-amber-900' };
  if (r.status === 'rejected') return { label: 'No fue aprobada', className: 'bg-red-100 text-red-900' };
  if (r.status === 'approved') {
    return r.ready_for_pickup
      ? { label: 'Lista para retirar en bodega', className: 'bg-green-600 text-white' }
      : { label: 'Aprobada: bodega la está preparando', className: 'bg-blue-100 text-blue-900' };
  }
  const st = getReturnState(loans, r.material_request_items || []);
  return st.key === 'picked' ? { label: 'Entregada', className: 'bg-green-100 text-green-900' } : st;
}

interface RequestCardProps {
  request: MaterialRequestWithItems;
  loans: LoanLike[];
  /** En las propias no hace falta repetir el nombre. */
  own?: boolean;
  /** Avisa si en bodega queda menos de lo pedido (al aprobar). */
  checkStock?: boolean;
  /** Dentro de una sección que ya dice en qué va, la etiqueta sobra. */
  hideStatus?: boolean;
  /** Muestra la lista entera (al preparar, aprobar o entregar no se puede pasar nada por alto). */
  showAll?: boolean;
  onView: () => void;
  children?: ReactNode;
}

export function RequestCard({ request: r, loans, own, checkStock, hideStatus, showAll, onView, children }: RequestCardProps) {
  const items = r.material_request_items || [];
  const shown = !showAll && items.length > 6 ? items.slice(0, 5) : items;
  const needed = neededText(r);
  const st = statusText(r, loans);

  return (
    <article className="rounded-2xl border-2 bg-card p-4 sm:p-5 shadow-sm flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-xl font-bold leading-tight break-words">{own ? `Solicitud N° ${requestNo(r)}` : requesterName(r)}</h3>
          <p className="text-base text-muted-foreground">
            {!own && <span className="font-semibold text-foreground">N° {requestNo(r)} · </span>}
            {format(new Date(r.request_date || r.created_at), "d 'de' MMMM, HH:mm", { locale: es })}
            {r.task_number && ` · Tarea ${r.task_number}`}
          </p>
        </div>
        {!hideStatus && <Badge className={cn('text-sm px-3 py-1', st.className)}>{st.label}</Badge>}
      </div>

      <ul className="rounded-xl bg-blue-50/70 border border-blue-100 divide-y divide-blue-100" aria-label="Lo que pidió">
        {shown.map(it => {
          const inv = it.inventory_items;
          const qty = Number(it.quantity_approved ?? it.quantity_requested);
          const short = checkStock && inv && Number(inv.available_quantity) < qty;
          return (
            <li key={it.id} className="flex items-start gap-3 px-3 py-2">
              <span className="shrink-0 min-w-14 text-right text-lg font-bold tabular-nums">{fmtQty(qty)}{isRefrigerant(inv?.name) ? ' kg' : ''}</span>
              <span className="min-w-0 text-base leading-snug pt-0.5 break-words">
                {inv?.name || 'Producto eliminado'}
                {it.is_exchange && <span className="text-sm text-muted-foreground"> (cambio por gastada)</span>}
                {short && (
                  <span className="mt-0.5 flex items-center gap-1 text-sm font-semibold text-red-700">
                    <AlertTriangle className="h-4 w-4 shrink-0" /> {Number(inv.available_quantity) > 0 ? `En bodega quedan solo ${fmtQty(inv.available_quantity)}` : 'No queda en bodega'}
                  </span>
                )}
              </span>
            </li>
          );
        })}
        {items.length > shown.length && <li className="px-3 py-2 text-base font-medium">Y {items.length - shown.length} productos más. Pulsa “Ver detalle”.</li>}
        {items.length === 0 && <li className="px-3 py-2 text-base text-muted-foreground">Sin productos</li>}
      </ul>

      {r.notes && <p className="text-base break-words"><strong>Nota:</strong> {r.notes}</p>}
      {needed && (
        <p className={cn('flex items-center gap-2 text-base', needed.urgent ? 'font-bold text-red-700' : 'text-muted-foreground')}>
          <CalendarClock className="h-5 w-5 shrink-0" /> {needed.text}
        </p>
      )}

      <div className="mt-auto pt-1 flex flex-col sm:flex-row sm:flex-wrap gap-2">
        {children}
        <Button variant="outline" className="h-12 text-base gap-2 sm:flex-1" onClick={onView}>
          <Eye className="h-5 w-5" /> Ver detalle
        </Button>
      </div>
    </article>
  );
}
