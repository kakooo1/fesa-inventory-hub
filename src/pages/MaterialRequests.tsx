import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckCircle2, ClipboardCheck, Clock, FileText, HandHelping, Info, PackageCheck, PackageOpen, PenLine, Plus, Search, ThumbsDown, ThumbsUp, User, Wrench, X, XCircle,
} from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useAuth } from '@/contexts/AuthContext';
import { useGlobalNotificationSound } from '@/hooks/useGlobalNotificationSound';
import {
  useApproveMaterialRequest, useLoans, useMarkReadyForPickup, useMaterialRequests, useRejectMaterialRequest, type MaterialRequestWithItems,
} from '@/hooks/useDatabase';
import { requestNo } from '@/lib/requestNo';
import { MaterialRequestForm } from '@/components/requests/MaterialRequestForm';
import { DeliveryDialog } from '@/components/requests/DeliveryDialog';
import { RequestDetailDialog } from '@/components/requests/RequestDetailDialog';
import { RequestSteps, type Step } from '@/components/requests/RequestSteps';
import { RequestCard, requesterName } from '@/components/requests/RequestCard';
import { ActionDialog, type RequestAction } from '@/components/requests/ActionDialog';

type Req = MaterialRequestWithItems;
type Tab = Omit<Step, 'count'> & { rows: Req[]; todo: string; empty: string; search?: boolean };

const PAGE = 20;
/** Nombres antiguos de las pestañas, por si alguien tiene un enlace guardado. */
const ALIAS: Record<string, string> = { despachadas: 'listos', retiradas: 'entregadas' };
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const byUrgency = (a: Req, b: Req) => (a.needed_by || '9999').localeCompare(b.needed_by || '9999') || a.request_date.localeCompare(b.request_date);

export default function MaterialRequests() {
  const { userProfile } = useAuth();
  const role = userProfile?.role;
  const me = userProfile?.user_id;
  const isAdmin = role === 'admin' || role === 'secretaria';
  const isBodega = role === 'bodeguero';
  const isWorker = role === 'technician' || role === 'supervisor';
  const canCreate = isWorker || role === 'secretaria';

  const { playNotificationSound } = useGlobalNotificationSound();
  const { data: requests = [], isLoading } = useMaterialRequests(undefined, isWorker ? me : undefined);
  const { data: loans = [] } = useLoans();
  const approve = useApproveMaterialRequest();
  const reject = useRejectMaterialRequest();
  const markReady = useMarkReadyForPickup();

  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'material' | 'tool'>('material');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [deliver, setDeliver] = useState<Req | null>(null);
  const [ask, setAsk] = useState<{ request: Req; action: RequestAction } | null>(null);
  const [done, setDone] = useState<{ title: string; next: string } | null>(null);
  const [tab, setTab] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const doneRef = useRef<HTMLDivElement>(null);

  // El menú ("Pedir materiales") abre el formulario directo; los accesos rápidos abren una pestaña
  const [searchParams, setSearchParams] = useSearchParams();
  const nuevo = searchParams.get('nuevo');
  const tabParam = searchParams.get('tab');
  useEffect(() => { if (tabParam) setTab(ALIAS[tabParam] || tabParam); }, [tabParam]);
  useEffect(() => {
    if (!nuevo) return;
    if (canCreate && (nuevo === 'material' || nuevo === 'herramienta')) {
      setFormMode(nuevo === 'herramienta' ? 'tool' : 'material');
      setFormOpen(true);
    }
    setSearchParams({}, { replace: true });
  }, [nuevo, canCreate, setSearchParams]);
  useEffect(() => { if (done) doneRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [done]);

  const loansOf = useMemo(() => {
    const map = new Map<string, typeof loans>();
    for (const l of loans) {
      const rid = (l as { request_id?: string | null }).request_id;
      if (rid) map.set(rid, [...(map.get(rid) || []), l]);
    }
    return map;
  }, [loans]);

  const tabs = useMemo<Tab[]>(() => {
    const pending = requests.filter(r => r.status === 'pending').sort(byUrgency);
    const preparing = requests.filter(r => r.status === 'approved' && !r.ready_for_pickup).sort(byUrgency);
    const ready = requests.filter(r => r.status === 'approved' && r.ready_for_pickup).sort(byUrgency);
    const delivered = requests.filter(r => r.status === 'returned');
    const rejected = requests.filter(r => r.status === 'rejected');

    if (isWorker) return [
      { value: 'pendientes', label: 'Esperando respuesta', hint: 'El jefe la revisa', Icon: Clock, color: 'amber', rows: pending,
        todo: 'El jefe todavía no responde. Si te equivocaste, abre “Ver detalle” y cámbiala.', empty: 'No tienes nada esperando respuesta.' },
      { value: 'aprobadas', label: 'En preparación', hint: 'Bodega la está juntando', Icon: PackageOpen, color: 'blue', rows: preparing,
        todo: 'Ya fue aprobada. Te avisaremos cuando puedas ir a buscarla.', empty: 'Bodega no está preparando nada tuyo.' },
      { value: 'listos', label: 'Lista para retirar', hint: 'Pasa a bodega', Icon: PackageCheck, color: 'green', mine: true, rows: ready,
        todo: 'Anda a bodega a buscarla. Allá firmas la entrega.', empty: 'No tienes nada por retirar.' },
      { value: 'entregadas', label: 'Ya las tengo', hint: 'Lo que retiraste', Icon: HandHelping, color: 'slate', rows: delivered, search: true,
        todo: '¿Te sobró algo? Abre “Ver detalle” y pulsa “Devolver sobrante”.', empty: 'Todavía no has retirado nada.' },
      { value: 'rechazadas', label: 'No aprobadas', hint: 'El jefe dijo que no', Icon: XCircle, color: 'red', rows: rejected, search: true,
        todo: 'En “Ver detalle” puedes leer el comentario del jefe.', empty: 'No tienes solicitudes rechazadas.' },
    ];

    if (isBodega) return [
      { value: 'aprobadas', label: '1. Preparar', hint: 'Junta las cosas', Icon: PackageOpen, color: 'amber', mine: true, rows: preparing,
        todo: 'Junta lo que sale en cada tarjeta. Cuando tengas todo, pulsa “Ya lo junté” y le avisamos a la persona.', empty: '¡Todo al día! No hay nada que preparar.' },
      { value: 'listos', label: '2. Entregar', hint: 'Cuando venga a buscarlo', Icon: PenLine, color: 'green', mine: true, rows: ready,
        todo: 'Cuando la persona llegue a bodega, pulsa “Entregar y firmar”. Firman los dos y listo.', empty: 'No hay nada esperando que lo retiren.' },
      { value: 'entregadas', label: '3. Entregadas', hint: 'Ya se las llevaron', Icon: ClipboardCheck, color: 'slate', rows: delivered, search: true,
        todo: 'Para ver el comprobante, recibir un sobrante o corregir una cantidad, pulsa “Ver detalle”.', empty: 'Todavía no hay entregas.' },
    ];

    const list: Tab[] = [
      { value: 'pendientes', label: 'Por aprobar', hint: 'Esperan tu respuesta', Icon: Clock, color: 'amber', mine: true, rows: pending,
        todo: 'Revisa lo que pidió cada persona y pulsa “Aprobar” o “Rechazar”. Puedes dejarle un mensaje.', empty: '¡Todo al día! Nadie está esperando tu respuesta.' },
      { value: 'aprobadas', label: 'Bodega preparando', hint: 'Ya aprobadas', Icon: PackageOpen, color: 'blue', rows: preparing,
        todo: 'El bodeguero las está juntando. Si él no está, puedes prepararlas tú y pulsar “Ya lo junté”.', empty: 'Bodega no tiene nada por preparar.' },
      { value: 'listos', label: 'Por retirar', hint: 'Listas en bodega', Icon: PackageCheck, color: 'green', rows: ready,
        todo: 'Falta que la persona pase a buscarlas. Si el bodeguero no está, puedes entregarlas tú.', empty: 'No hay nada esperando que lo retiren.' },
      { value: 'entregadas', label: 'Entregadas', hint: 'Ya se las llevaron', Icon: ClipboardCheck, color: 'slate', rows: delivered, search: true,
        todo: 'En “Ver detalle” está el comprobante firmado.', empty: 'Todavía no hay entregas.' },
      { value: 'rechazadas', label: 'Rechazadas', hint: 'No se aprobaron', Icon: XCircle, color: 'red', rows: rejected, search: true,
        todo: 'Estas no descontaron stock.', empty: 'No hay solicitudes rechazadas.' },
    ];
    if (canCreate) list.push({
      value: 'mias', label: 'Mis solicitudes', hint: 'Lo que pediste tú', Icon: User, color: 'violet', rows: requests.filter(r => r.requester_id === me), search: true,
      todo: 'Lo que pides tú lo aprueba el administrador. Te llega un aviso.', empty: 'Todavía no has pedido nada.' });
    return list;
  }, [requests, isWorker, isBodega, canCreate, me]);

  if (!userProfile) {
    return <MainLayout><PageHeader title="Solicitudes" /><Skeleton className="h-64" /></MainLayout>;
  }
  if (!isAdmin && !isBodega && !isWorker) {
    return (
      <MainLayout>
        <PageHeader title="Solicitudes" description="No tienes permiso para entrar aquí" />
        <Alert className="bg-amber-50 border-amber-200">
          <FileText className="h-4 w-4 text-amber-600" />
          <AlertDescription className="text-amber-800">Si crees que es un error, avisa al administrador.</AlertDescription>
        </Alert>
      </MainLayout>
    );
  }

  const current = tabs.find(t => t.value === tab) ?? (isWorker ? tabs.find(t => t.mine && t.rows.length) : undefined) ?? tabs[0];
  const goTo = (v: string) => { setTab(v); setSearch(''); setLimit(PAGE); setDone(null); };
  const q = plain(search.trim());
  const rows = !q ? current.rows : current.rows.filter(r =>
    plain(`${requesterName(r)} ${requestNo(r)} ${r.task_number || ''} ${(r.material_request_items || []).map(i => i.inventory_items?.name).join(' ')}`).includes(q));
  const mayDecide = (r: Req) => isAdmin && r.status === 'pending' && (role === 'admin' || r.requester_id !== me);
  const detail = requests.find(r => r.id === detailId) ?? null;
  const busy = approve.isPending || reject.isPending || markReady.isPending;

  const run = async (request: Req, action: RequestAction, comment?: string) => {
    const who = requesterName(request);
    const no = requestNo(request);
    try {
      if (action === 'approve') {
        await approve.mutateAsync({ requestId: request.id, approvedBy: userProfile.user_id, comment });
        setDone({ title: `Aprobaste la solicitud N° ${no} de ${who}`, next: 'Le avisamos, y ahora bodega la va a preparar.' });
      } else if (action === 'reject') {
        await reject.mutateAsync({ requestId: request.id, rejectedBy: userProfile.user_id, comment });
        setDone({ title: `Rechazaste la solicitud N° ${no} de ${who}`, next: 'Le avisamos. No se descontó nada del stock.' });
      } else {
        await markReady.mutateAsync({ requestId: request.id, markedBy: userProfile.user_id });
        setDone({ title: `La solicitud N° ${no} de ${who} quedó lista`, next: `Le avisamos que pase a buscarla. Ahora está en “${tabs.find(t => t.value === 'listos')?.label}”.` });
      }
      playNotificationSound();
      setAsk(null);
      setDetailId(null);
    } catch (error) {
      console.error('Error en la solicitud:', error); // el aviso de error ya se mostró
    }
  };

  return (
    <MainLayout>
      <PageHeader
        className="mb-5"
        title={isWorker ? 'Mis solicitudes' : isBodega ? 'Pedidos de bodega' : 'Solicitudes'}
        description={isWorker ? 'Aquí ves en qué va cada cosa que pediste' : isBodega ? 'Primero prepara, después entrega' : 'Lo que piden los trabajadores'}
        actions={canCreate ? (
          <div className="flex flex-col sm:flex-row gap-2 w-full">
            <Button variant="outline" size="lg" className="h-12 text-base gap-2" onClick={() => { setFormMode('tool'); setFormOpen(true); }}>
              <Wrench className="h-5 w-5" /> Pedir herramientas
            </Button>
            <Button size="lg" className="h-12 text-base gap-2" onClick={() => { setFormMode('material'); setFormOpen(true); }}>
              <Plus className="h-5 w-5" /> Pedir materiales
            </Button>
          </div>
        ) : undefined}
      />

      {done && (
        <div ref={doneRef} role="status" className="mb-5 flex items-start gap-3 rounded-2xl border-2 border-green-600 bg-green-50 p-4 text-green-950">
          <CheckCircle2 className="h-9 w-9 shrink-0 text-green-700" aria-hidden="true" />
          <div className="flex-1 min-w-0">
            <p className="text-lg font-bold leading-tight break-words">¡Listo! {done.title}</p>
            <p className="text-base">{done.next}</p>
          </div>
          <Button variant="ghost" size="icon" aria-label="Cerrar aviso" onClick={() => setDone(null)}><X className="h-5 w-5" /></Button>
        </div>
      )}

      <RequestSteps steps={tabs.map(({ rows: list, ...t }) => ({ ...t, count: list.length }))} value={current.value} onChange={goTo} />

      <section className="mt-6 pb-36" aria-label={current.label}>
        {current.rows.length > 0 && (
          <p className="mb-4 flex items-start gap-2 text-lg leading-snug">
            <Info className="h-6 w-6 shrink-0 text-primary mt-0.5" aria-hidden="true" /> {current.todo}
          </p>
        )}
        {current.search && current.rows.length > 5 && (
          <div className="relative mb-4 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" aria-hidden="true" />
            <Input value={search} onChange={e => { setSearch(e.target.value); setLimit(PAGE); }} className="h-12 pl-10 text-base" aria-label="Buscar solicitud" placeholder={isWorker ? 'Busca por producto o N°' : 'Busca por nombre, producto o N°'} />
          </div>
        )}

        {isLoading ? (
          <div className="grid lg:grid-cols-2 gap-4"><Skeleton className="h-56 rounded-2xl" /><Skeleton className="h-56 rounded-2xl" /></div>
        ) : rows.length === 0 ? (
          <div className="rounded-2xl border-2 border-green-200 bg-green-50 p-8 text-center">
            {q ? <Search className="h-12 w-12 mx-auto text-green-700" /> : <CheckCircle2 className="h-12 w-12 mx-auto text-green-700" />}
            <p className="mt-2 text-xl font-semibold text-green-950">{q ? 'No encontramos nada con eso' : current.empty}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {rows.slice(0, limit).map(r => (
              <RequestCard key={r.id} request={r} loans={loansOf.get(r.id) || []} own={isWorker} showAll={!current.search} checkStock={mayDecide(r)} hideStatus={!['entregadas', 'mias'].includes(current.value)} onView={() => setDetailId(r.id)}>
                {current.value !== 'mias' && mayDecide(r) && (
                  <>
                    <Button className="h-12 text-base gap-2 sm:flex-1 bg-green-700 hover:bg-green-800 text-white" onClick={() => setAsk({ request: r, action: 'approve' })}>
                      <ThumbsUp className="h-5 w-5" /> Aprobar
                    </Button>
                    <Button variant="outline" className="h-12 text-base gap-2 sm:flex-1 border-red-400 text-red-800 hover:bg-red-50 hover:text-red-900" onClick={() => setAsk({ request: r, action: 'reject' })}>
                      <ThumbsDown className="h-5 w-5" /> Rechazar
                    </Button>
                  </>
                )}
                {current.value === 'pendientes' && isAdmin && !mayDecide(r) && (
                  <p className="w-full rounded-lg bg-violet-50 border border-violet-200 px-3 py-2 text-base text-violet-950">Esta la pediste tú: la aprueba el administrador.</p>
                )}
                {!isWorker && current.value === 'aprobadas' && (
                  <Button className="h-12 text-base gap-2 sm:flex-[2]" variant={isBodega ? 'default' : 'outline'} onClick={() => setAsk({ request: r, action: 'ready' })}>
                    <PackageCheck className="h-5 w-5" /> Ya lo junté
                  </Button>
                )}
                {!isWorker && current.value === 'listos' && (
                  <Button className="h-12 text-base gap-2 sm:flex-[2]" variant={isBodega ? 'default' : 'outline'} onClick={() => setDeliver(r)}>
                    <PenLine className="h-5 w-5" /> Entregar y firmar
                  </Button>
                )}
              </RequestCard>
            ))}
          </div>
        )}
        {rows.length > limit && (
          <div className="mt-4 text-center">
            <Button variant="outline" size="lg" className="h-12 text-base" onClick={() => setLimit(l => l + PAGE)}>Ver más ({rows.length - limit})</Button>
          </div>
        )}
      </section>

      {canCreate && (
        <MaterialRequestForm
          open={formOpen}
          onOpenChange={setFormOpen}
          requesterId={userProfile.user_id}
          onSuccess={() => goTo(isWorker ? 'pendientes' : 'mias')}
          mode={formMode}
        />
      )}

      <RequestDetailDialog
        request={detail}
        open={!!detail}
        onOpenChange={o => !o && setDetailId(null)}
        onApprove={comment => detail && run(detail, 'approve', comment)}
        onReject={comment => detail && run(detail, 'reject', comment)}
        isLoading={busy}
        showApprovalButtons={!!detail && mayDecide(detail)}
      />

      <ActionDialog request={ask?.request ?? null} action={ask?.action ?? 'approve'} busy={busy} onClose={() => setAsk(null)} onConfirm={comment => ask && run(ask.request, ask.action, comment)} />

      {(isAdmin || isBodega) && (
        <DeliveryDialog
          request={deliver}
          open={!!deliver}
          onOpenChange={o => !o && setDeliver(null)}
          onDelivered={r => setDone({ title: `Entregaste la solicitud N° ${requestNo(r)} a ${requesterName(r)}`, next: 'Quedó firmada y guardada. El comprobante está en “Ver detalle”.' })}
        />
      )}
    </MainLayout>
  );
}
