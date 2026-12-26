import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  Plus, Clock, PackageCheck, CalendarDays, CheckCircle2, XCircle, AlertTriangle, Undo2, ArrowRight, ClipboardList, CalendarCheck, ThumbsUp, Fuel, Wrench,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { useLoans, useMaterialRequests, type MaterialRequestWithItems } from '@/hooks/useDatabase';
import { cylinderOut } from '@/lib/refrigerant';
import { MaterialRequestForm } from './MaterialRequestForm';
import { useLeaveRequests } from '@/hooks/useLeave';
import { useFuelRequests } from '@/hooks/useFuel';
import { describeLeave } from '@/components/leave/leaveUtils';

type Tone = 'wait' | 'progress' | 'ready' | 'out' | 'late' | 'rejected';

const TONES: Record<Tone, { box: string; icon: string; badge: string }> = {
  wait:     { box: 'border-slate-200 bg-white',      icon: 'bg-slate-100 text-slate-700',  badge: 'bg-slate-100 text-slate-800' },
  progress: { box: 'border-blue-200 bg-blue-50/50',  icon: 'bg-blue-100 text-blue-700',    badge: 'bg-blue-100 text-blue-800' },
  ready:    { box: 'border-green-300 bg-green-50',   icon: 'bg-green-600 text-white',      badge: 'bg-green-600 text-white' },
  out:      { box: 'border-amber-200 bg-amber-50/60',icon: 'bg-amber-100 text-amber-700',  badge: 'bg-amber-100 text-amber-900' },
  late:     { box: 'border-red-300 bg-red-50',       icon: 'bg-red-600 text-white',        badge: 'bg-red-600 text-white' },
  rejected: { box: 'border-red-200 bg-white',        icon: 'bg-red-100 text-red-700',      badge: 'bg-red-100 text-red-800' },
};

const STEPS = ['Enviada', 'Aprobada', 'Lista', 'Retirada'];

const day = (d: string) => format(new Date(d.length === 10 ? `${d}T12:00:00` : d), "EEEE d 'de' MMMM", { locale: es });

interface CardInfo {
  tone: Tone;
  step: number; // 0..3, -1 sin barra
  title: string;
  message: string;
  Icon: typeof Clock;
}

function describe(
  r: MaterialRequestWithItems,
  pendingTools: { expected_return: string }[]
): CardInfo | null {
  if (r.status === 'pending') {
    return { tone: 'wait', step: 0, Icon: Clock, title: 'Esperando aprobación',
      message: 'Tu solicitud fue enviada. El jefe la tiene que aprobar.' };
  }
  if (r.status === 'approved' && !r.ready_for_pickup) {
    return { tone: 'progress', step: 1, Icon: PackageCheck, title: 'Aprobada, en preparación',
      message: 'El bodeguero está juntando tus materiales. Te avisaremos cuando estén listos.' };
  }
  if (r.status === 'approved' && r.ready_for_pickup) {
    return { tone: 'ready', step: 2, Icon: CheckCircle2, title: '¡Lista para retirar!',
      message: 'Pasa a bodega a buscar tus materiales. Allí firmarás la entrega.' };
  }
  if (r.status === 'returned' && pendingTools.length > 0) {
    const due = pendingTools.map(l => l.expected_return).sort()[0];
    const late = new Date(due) < new Date();
    return late
      ? { tone: 'late', step: 3, Icon: AlertTriangle, title: 'Devolución atrasada',
          message: `Debías devolver las herramientas el ${day(due)}. Llévalas a bodega lo antes posible.` }
      : { tone: 'out', step: 3, Icon: Undo2, title: 'Tienes herramientas por devolver',
          message: `Devuélvelas a bodega a más tardar el ${day(due)}.` };
  }
  if (r.status === 'returned' && (r.material_request_items || []).some(cylinderOut)) {
    return { tone: 'out', step: 3, Icon: Undo2, title: 'Tienes una bombona por devolver',
      message: 'Cuando termines, lleva la bombona de refrigerante a bodega para pesarla.' };
  }
  if (r.status === 'rejected') {
    return { tone: 'rejected', step: -1, Icon: XCircle, title: 'No fue aprobada',
      message: 'Esta solicitud fue rechazada. Si tienes dudas, habla con tu jefe.' };
  }
  return null; // entregada y sin pendientes: ya no se muestra
}

function itemsSummary(r: MaterialRequestWithItems) {
  const list = (r.material_request_items || []).map(
    it => `${it.inventory_items?.name || 'Material'} × ${it.quantity_approved ?? it.quantity_requested}`
  );
  if (list.length <= 3) return list.join(' · ');
  return `${list.slice(0, 3).join(' · ')} y ${list.length - 3} más`;
}

/** Panel grande y simple con las solicitudes propias en curso y las rechazadas recientes. */
export function MyRequestsPanel({ hideActions = false }: { hideActions?: boolean } = {}) {
  const { userProfile } = useAuth();
  const { data: requests = [], isLoading } = useMaterialRequests(undefined, userProfile?.user_id);
  const { data: loans = [] } = useLoans();
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'material' | 'tool'>('material');

  const cards = useMemo(() => {
    const monthAgo = Date.now() - 30 * 86400000;
    return requests
      .map(r => {
        const pendingTools = loans.filter(
          l => (l as { request_id?: string | null }).request_id === r.id && !l.returned_at
        );
        const info = describe(r, pendingTools);
        if (!info) return null;
        if (info.tone === 'rejected') {
          const when = new Date(r.rejected_date || r.updated_at).getTime();
          if (when < monthAgo) return null; // solo rechazadas del último mes
        }
        return { r, info };
      })
      .filter((x): x is { r: MaterialRequestWithItems; info: CardInfo } => !!x)
      .sort((a, b) => {
        const order: Tone[] = ['late', 'ready', 'out', 'progress', 'wait', 'rejected'];
        return order.indexOf(a.info.tone) - order.indexOf(b.info.tone);
      });
  }, [requests, loans]);

  if (!userProfile) return null;

  return (
    <section className="mb-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
        <div>
          <h2 className="text-2xl font-bold">Mis solicitudes</h2>
          <p className="text-base text-muted-foreground">Aquí ves en qué va cada cosa que pediste.</p>
        </div>
        {!hideActions && <div className="flex flex-col sm:flex-row gap-2">
          <Button asChild variant="outline" size="lg" className="h-12 text-base gap-2">
            <Link to="/fuel-request"><Fuel className="h-5 w-5" /> Pedir petróleo</Link>
          </Button>
          <Button onClick={() => { setFormMode('tool'); setFormOpen(true); }} variant="outline" size="lg" className="h-12 text-base gap-2">
            <Wrench className="h-5 w-5" />
            Pedir herramientas
          </Button>
          <Button onClick={() => { setFormMode('material'); setFormOpen(true); }} size="lg" className="h-12 text-base gap-2">
            <Plus className="h-5 w-5" />
            Pedir materiales
          </Button>
        </div>}
      </div>

      {isLoading ? (
        <div className="h-28 rounded-xl bg-muted animate-pulse" />
      ) : cards.length === 0 ? (
        <div className="rounded-xl border-2 border-dashed p-8 text-center">
          <ClipboardList className="h-10 w-10 mx-auto text-muted-foreground mb-2" />
          <p className="text-lg font-medium">No tienes solicitudes en curso</p>
          <p className="text-muted-foreground">Cuando necesites algo, usa los botones grandes de arriba.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {cards.map(({ r, info }) => {
            const t = TONES[info.tone];
            return (
              <article key={r.id} className={cn('rounded-xl border-2 p-5', t.box)}>
                <div className="flex items-start gap-4">
                  <div className={cn('rounded-full p-3 shrink-0', t.icon)}>
                    <info.Icon className="h-7 w-7" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className={cn('inline-block rounded-full px-3 py-1 text-sm font-semibold', t.badge)}>
                      {info.title}
                    </span>
                    <p className="mt-2 text-base leading-snug">{info.message}</p>
                    {r.admin_comment && (
                      <p className="mt-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-base text-blue-950 whitespace-pre-wrap break-words">
                        <strong>{r.admin_comment_by?.trim() || 'Administración'}:</strong> {r.admin_comment}
                      </p>
                    )}
                    <p className="mt-2 text-sm text-muted-foreground">
                      <span className="font-medium text-foreground">Pediste:</span> {itemsSummary(r)}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Enviada el {format(new Date(r.request_date || r.created_at), "d 'de' MMMM 'a las' HH:mm", { locale: es })}
                      {r.needed_by ? ` · La necesitas para el ${format(new Date(`${r.needed_by}T12:00:00`), "d 'de' MMMM", { locale: es })}` : ''}
                    </p>
                  </div>
                </div>

                {info.step >= 0 && (
                  <ol className="mt-4 grid grid-cols-4 gap-1" aria-label="Avance de la solicitud">
                    {STEPS.map((label, i) => (
                      <li key={label} className="text-center">
                        <div className={cn('h-2 rounded-full', i <= info.step ? 'bg-primary' : 'bg-muted')} />
                        <span className={cn('mt-1 block text-xs', i <= info.step ? 'font-semibold' : 'text-muted-foreground')}>
                          {label}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </article>
            );
          })}
        </div>
      )}

      <div className="mt-3 text-right">
        <Link to="/material-requests" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
          Ver todas mis solicitudes <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      <MaterialRequestForm open={formOpen} onOpenChange={setFormOpen} requesterId={userProfile.user_id} mode={formMode} />
    </section>
  );
}

/** Para jefe y bodeguero: cuántas solicitudes esperan una acción suya, en grande. */
export function StaffRequestsPanel() {
  const { userProfile } = useAuth();
  const { data: requests = [] } = useMaterialRequests();
  const { data: loans = [] } = useLoans();
  const role = userProfile?.role;
  const { data: leaves = [] } = useLeaveRequests();
  const pendingLeaves = leaves.filter(l => l.status === 'pending');
  const adminLike = role === 'admin' || role === 'secretaria';
  const { data: fuelReqs = [] } = useFuelRequests();
  const pendingFuel = fuelReqs.filter(f => f.status === 'pending');
  const monthAgo = Date.now() - 30 * 86400000;
  const approvedLeavesMonth = leaves.filter(l => l.status === 'approved' && l.decided_at && new Date(l.decided_at).getTime() > monthAgo);
  const todayYmd = new Date().toLocaleDateString('en-CA');
  // Permisos y vacaciones aprobados que están en curso o vienen
  const upcomingLeaves = leaves
    .filter(l => l.status === 'approved')
    .map(l => ({ l, start: (l.kind === 'vacaciones' ? l.vacation_from : l.permit_date) || '', end: (l.kind === 'vacaciones' ? l.vacation_to : l.permit_date) || '' }))
    .filter(x => x.end >= todayYmd)
    .sort((a, b) => a.start.localeCompare(b.start))
    .slice(0, 8);

  const pending = requests.filter(r => r.status === 'pending');
  const preparing = requests.filter(r => r.status === 'approved' && !r.ready_for_pickup);
  const ready = requests.filter(r => r.status === 'approved' && r.ready_for_pickup);
  const lateLoans = loans.filter(l => !l.returned_at && new Date(l.expected_return) < new Date());
  const approvedMonth = requests.filter(
    r => (r.status === 'approved' || r.status === 'returned') && r.approved_date && new Date(r.approved_date).getTime() > monthAgo
  );
  const rejectedMonth = requests.filter(
    r => r.status === 'rejected' && new Date(r.rejected_date || r.updated_at).getTime() > Date.now() - 30 * 86400000
  );

  const tiles = [
    (role === 'admin' || role === 'secretaria') && { n: pending.length, label: 'Por aprobar', hint: 'Solicitudes de materiales', tone: 'wait' as Tone, Icon: Clock },
    (role === 'admin' || role === 'secretaria') && { n: pendingLeaves.length, label: 'Permisos por aprobar', hint: 'Permisos y vacaciones', tone: 'wait' as Tone, Icon: CalendarDays, href: '/leave' },
    { n: preparing.length, label: 'En preparación', hint: role === 'bodeguero' ? 'Debes prepararlas' : 'Bodega las está preparando', tone: 'progress' as Tone, Icon: PackageCheck },
    { n: ready.length, label: 'Listas para entregar', hint: 'Esperan que las retiren', tone: 'ready' as Tone, Icon: CheckCircle2 },
    (adminLike || role === 'bodeguero') && { n: pendingFuel.length, label: 'Petróleo por cargar', hint: 'Pedidos de técnicos y supervisores', tone: 'progress' as Tone, Icon: Fuel, href: '/fuel' },
    { n: lateLoans.length, label: 'Devoluciones atrasadas', hint: 'Herramientas fuera de plazo', tone: 'late' as Tone, Icon: AlertTriangle },
    adminLike && { n: approvedMonth.length, label: 'Aprobadas (30 días)', hint: 'Solicitudes de materiales', tone: 'ready' as Tone, Icon: ThumbsUp, href: '/history' },
    adminLike && { n: approvedLeavesMonth.length, label: 'Permisos aprobados', hint: 'Últimos 30 días', tone: 'ready' as Tone, Icon: CalendarCheck, href: '/leave' },
    role !== 'bodeguero' && { n: rejectedMonth.length, label: 'Rechazadas (30 días)', hint: 'No fueron aprobadas', tone: 'rejected' as Tone, Icon: XCircle },
  ].filter(Boolean) as { n: number; label: string; hint: string; tone: Tone; Icon: typeof Clock; href?: string }[];

  return (
    <section className="mb-8">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-2xl font-bold">Solicitudes</h2>
        <Link to="/material-requests" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
          Ir a solicitudes <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
      <div className={cn('grid grid-cols-2 lg:grid-cols-3 gap-3', adminLike ? 'xl:grid-cols-4' : 'xl:grid-cols-6')}>
        {tiles.map(t => {
          const tone = TONES[t.tone];
          const active = t.n > 0;
          return (
            <Link
              key={t.label}
              to={t.href || '/material-requests'}
              className={cn(
                'rounded-xl border-2 p-4 transition-shadow hover:shadow-md',
                active ? tone.box : 'border-slate-200 bg-white opacity-70'
              )}
            >
              <div className="flex items-center gap-2">
                <t.Icon className={cn('h-5 w-5', active && (t.tone === 'late' || t.tone === 'rejected') ? 'text-red-600' : 'text-muted-foreground')} />
                <span className="text-sm font-semibold">{t.label}</span>
              </div>
              <p className="text-4xl font-bold mt-2">{t.n}</p>
              <p className="text-xs text-muted-foreground mt-1">{t.hint}</p>
            </Link>
          );
        })}
      </div>

      {adminLike && (
        <div className="mt-6 rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-lg font-bold flex items-center gap-2"><CalendarCheck className="h-5 w-5 text-green-700" /> Permisos y vacaciones aprobados</h3>
            <Link to="/leave" className="text-sm font-medium text-primary hover:underline">Ver todos</Link>
          </div>
          {upcomingLeaves.length === 0 ? (
            <p className="text-sm text-muted-foreground">No hay permisos aprobados para hoy ni para los próximos días.</p>
          ) : (
            <ul className="divide-y">
              {upcomingLeaves.map(({ l, start, end }) => {
                const now = start <= todayYmd && end >= todayYmd;
                return (
                  <li key={l.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold">{l.requester_name}</p>
                      <p className="text-sm text-muted-foreground">{describeLeave(l)}</p>
                    </div>
                    <span className={cn('rounded-full px-2.5 py-1 text-xs font-medium', now ? 'bg-green-600 text-white' : 'bg-green-100 text-green-800')}>
                      {now ? 'Hoy' : 'Aprobado'}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
