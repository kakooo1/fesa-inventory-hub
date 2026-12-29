import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { CalendarDays, Eye, Pencil, Plus } from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { useLeaveRequests, useWorkers } from '@/hooks/useLeave';
import { LeaveRequestDialog } from '@/components/leave/LeaveRequestDialog';
import { LeaveReviewDialog } from '@/components/leave/LeaveReviewDialog';
import { WorkerDataDialog } from '@/components/leave/WorkerDataDialog';
import {
  computeBalance, fmtYmd, describeLeave, fmtDays, folioText, seniorityText, STATUS_INFO,
  type LeaveRequest, type WorkerData,
} from '@/components/leave/leaveUtils';

function LeaveTable({ rows, showName, onOpen }: { rows: LeaveRequest[]; showName: boolean; onOpen: (r: LeaveRequest) => void }) {
  if (rows.length === 0) {
    return (
      <div className="rounded-xl border-2 border-dashed p-10 text-center">
        <CalendarDays className="h-10 w-10 mx-auto text-muted-foreground mb-2" />
        <p className="text-lg font-medium">No hay solicitudes aquí</p>
      </div>
    );
  }
  return (
    <div className="rounded-xl border bg-card overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 border-b">
          <tr>
            <th className="px-3 py-2.5 text-left font-medium">N°</th>
            <th className="px-3 py-2.5 text-left font-medium">Solicitado</th>
            {showName && <th className="px-3 py-2.5 text-left font-medium">Trabajador</th>}
            <th className="px-3 py-2.5 text-left font-medium">Qué pidió</th>
            <th className="px-3 py-2.5 text-left font-medium">Estado</th>
            <th className="px-3 py-2.5" />
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.id} className="border-b last:border-0 hover:bg-muted/30 cursor-pointer" onClick={() => onOpen(r)}>
              <td className="px-3 py-2.5 font-mono text-xs">{folioText(r.folio)}</td>
              <td className="px-3 py-2.5 whitespace-nowrap">{format(new Date(r.created_at), 'dd/MM/yyyy', { locale: es })}</td>
              {showName && <td className="px-3 py-2.5 font-medium whitespace-nowrap">{r.requester_name}</td>}
              <td className="px-3 py-2.5 min-w-[240px]">{describeLeave(r)}</td>
              <td className="px-3 py-2.5"><Badge className={STATUS_INFO[r.status].cls}>{STATUS_INFO[r.status].label}</Badge></td>
              <td className="px-3 py-2.5 text-right">
                <Button variant="ghost" size="sm" aria-label="Ver" onClick={(e) => { e.stopPropagation(); onOpen(r); }}>
                  <Eye className="h-4 w-4" />
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function LeavePage() {
  const { userProfile } = useAuth();
  const isAdmin = (userProfile?.role === 'admin' || userProfile?.role === 'secretaria');
  const { data: requests = [], isLoading } = useLeaveRequests();
  const { data: workers = [] } = useWorkers();

  const [formOpen, setFormOpen] = useState(false);
  const [selected, setSelected] = useState<LeaveRequest | null>(null);
  const [editWorker, setEditWorker] = useState<WorkerData | null>(null);

  const me = workers.find(w => w.user_id === userProfile?.user_id);
  const mine = requests.filter(r => r.requester_id === userProfile?.user_id);
  const myBalance = computeBalance(me, mine);
  const pending = requests.filter(r => r.status === 'pending');

  const selectedWorker = workers.find(w => w.user_id === selected?.requester_id);
  const balances = useMemo(
    () => workers.filter(w => w.active !== false).map(w => ({ w, b: computeBalance(w, requests) })),
    [workers, requests]
  );

  return (
    <MainLayout>
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-6">
        <PageHeader title="Permisos y vacaciones" description="Solicita permisos o vacaciones y revisa su estado" />
        <Button size="lg" className="h-12 text-base gap-2" onClick={() => setFormOpen(true)}>
          <Plus className="h-5 w-5" /> Solicitar permiso
        </Button>
      </div>

      {/* Mi saldo */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <div className="rounded-xl border-2 border-primary/30 bg-primary/5 p-4">
          <p className="text-sm font-semibold">Mis vacaciones disponibles</p>
          <p className="text-4xl font-bold mt-1">{myBalance.hasHireDate ? String(myBalance.available).replace('.', ',') : '—'}</p>
          <p className="text-xs text-muted-foreground">{myBalance.renewsOn ? `Se renuevan el ${fmtYmd(myBalance.renewsOn)}. No se acumulan.` : 'falta tu fecha de ingreso'}</p>
        </div>
        <div className="rounded-xl border p-4">
          <p className="text-sm font-semibold">Usados</p>
          <p className="text-4xl font-bold mt-1">{String(myBalance.used).replace('.', ',')}</p>
          <p className="text-xs text-muted-foreground">días aprobados este año</p>
        </div>
        <div className="rounded-xl border p-4">
          <p className="text-sm font-semibold">Por aprobar</p>
          <p className="text-4xl font-bold mt-1">{String(myBalance.pending).replace('.', ',')}</p>
          <p className="text-xs text-muted-foreground">días en espera</p>
        </div>
        <div className="rounded-xl border p-4">
          <p className="text-sm font-semibold">Antigüedad</p>
          <p className="text-lg font-bold mt-2">{seniorityText(me?.hire_date)}</p>
        </div>
      </div>

      {isLoading ? (
        <Skeleton className="h-64 w-full rounded-xl" />
      ) : (
        <Tabs defaultValue={isAdmin ? 'pendientes' : 'mias'}>
          <TabsList className="mb-4">
            {isAdmin && (
              <TabsTrigger value="pendientes">
                Por aprobar {pending.length > 0 && <span className="ml-1.5 rounded-full bg-amber-500 text-white text-xs px-1.5">{pending.length}</span>}
              </TabsTrigger>
            )}
            <TabsTrigger value="mias">Mis solicitudes</TabsTrigger>
            {isAdmin && <TabsTrigger value="todas">Todas</TabsTrigger>}
            {isAdmin && <TabsTrigger value="saldos">Saldos</TabsTrigger>}
          </TabsList>

          {isAdmin && (
            <TabsContent value="pendientes">
              <LeaveTable rows={pending} showName onOpen={setSelected} />
            </TabsContent>
          )}
          <TabsContent value="mias">
            <LeaveTable rows={mine} showName={false} onOpen={setSelected} />
          </TabsContent>
          {isAdmin && (
            <TabsContent value="todas">
              <LeaveTable rows={requests} showName onOpen={setSelected} />
            </TabsContent>
          )}
          {isAdmin && (
            <TabsContent value="saldos">
              <div className="rounded-xl border bg-card overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 border-b">
                    <tr>
                      <th className="px-3 py-2.5 text-left font-medium">Trabajador</th>
                      <th className="px-3 py-2.5 text-left font-medium">RUT</th>
                      <th className="px-3 py-2.5 text-left font-medium">Antigüedad</th>
                      <th className="px-3 py-2.5 text-right font-medium">Del año</th>
                      <th className="px-3 py-2.5 text-right font-medium">Usados</th>
                      <th className="px-3 py-2.5 text-right font-medium">Por aprobar</th>
                      <th className="px-3 py-2.5 text-right font-medium">Disponibles</th>
                      <th className="px-3 py-2.5 text-left font-medium">Se renueva</th>
                      <th className="px-3 py-2.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {balances.map(({ w, b }) => (
                      <tr key={w.user_id} className="border-b last:border-0">
                        <td className="px-3 py-2.5 font-medium whitespace-nowrap">{w.name}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap">{w.rut || <span className="text-amber-700">Falta</span>}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap">{w.hire_date ? seniorityText(w.hire_date) : <span className="text-amber-700">Falta fecha de ingreso</span>}</td>
                        <td className="px-3 py-2.5 text-right">{String(b.earned).replace('.', ',')}</td>
                        <td className="px-3 py-2.5 text-right">{String(b.used).replace('.', ',')}</td>
                        <td className="px-3 py-2.5 text-right">{String(b.pending).replace('.', ',')}</td>
                        <td className={cn('px-3 py-2.5 text-right font-bold', b.available < 0 && 'text-red-700')}>
                          {b.hasHireDate ? fmtDays(b.available) : '—'}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">{b.renewsOn ? fmtYmd(b.renewsOn) : '—'}</td>
                        <td className="px-3 py-2.5 text-right">
                          <Button variant="ghost" size="sm" className="gap-1" onClick={() => setEditWorker(w)}>
                            <Pencil className="h-4 w-4" /> Datos
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-muted-foreground mt-2">
En cada aniversario de ingreso la cuenta vuelve a los días del año (15) y lo que no se usó no se acumula. Quien aún no cumple 1 año ve lo proporcional (1,25 por mes). Se descuentan las vacaciones aprobadas y los permisos aprobados con “descontar vacaciones”.
              </p>
            </TabsContent>
          )}
        </Tabs>
      )}

      <LeaveRequestDialog open={formOpen} onOpenChange={setFormOpen} worker={me} myRequests={mine} />
      <LeaveReviewDialog
        request={selected}
        open={!!selected}
        onOpenChange={(o) => !o && setSelected(null)}
        worker={selectedWorker}
        allRequests={requests.filter(r => r.requester_id === selected?.requester_id)}
      />
      <WorkerDataDialog worker={editWorker} open={!!editWorker} onOpenChange={(o) => !o && setEditWorker(null)} />
    </MainLayout>
  );
}
