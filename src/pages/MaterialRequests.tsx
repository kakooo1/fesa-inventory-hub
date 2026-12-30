import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, PackageOpen, FileText, Wrench } from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/AuthContext';
import { useGlobalNotificationSound } from '@/hooks/useGlobalNotificationSound';
import {
  useMaterialRequests,
  useApproveMaterialRequest,
  useRejectMaterialRequest,
  useMarkReadyForPickup,
  useMarkAsPickedUp,
  MaterialRequestWithItems,
} from '@/hooks/useDatabase';
import { MaterialRequestForm } from '@/components/requests/MaterialRequestForm';
import { MaterialRequestList } from '@/components/requests/MaterialRequestList';
import { DeliveryDialog } from '@/components/requests/DeliveryDialog';
import { RequestDetailDialog } from '@/components/requests/RequestDetailDialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Alert, AlertDescription } from '@/components/ui/alert';

export default function MaterialRequests() {
  const { userProfile } = useAuth();
  const { playNotificationSound } = useGlobalNotificationSound();
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'material' | 'tool'>('material');
  const [selectedRequest, setSelectedRequest] = useState<MaterialRequestWithItems | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('pendientes');

  // El menú de la izquierda ("Pedir materiales" / "Pedir herramientas") abre el formulario directo
  const [searchParams, setSearchParams] = useSearchParams();
  const nuevo = searchParams.get('nuevo');
  // Los accesos rápidos de bodega abren directo una pestaña (?tab=listos)
  const tabParam = searchParams.get('tab');
  useEffect(() => { if (tabParam) setActiveTab(tabParam); }, [tabParam]);
  const canCreate = ['technician', 'supervisor', 'secretaria'].includes(userProfile?.role || '');
  useEffect(() => {
    if (!nuevo) return;
    if (canCreate && (nuevo === 'material' || nuevo === 'herramienta')) {
      setFormMode(nuevo === 'herramienta' ? 'tool' : 'material');
      setFormOpen(true);
    }
    setSearchParams({}, { replace: true });
  }, [nuevo, canCreate, setSearchParams]);

  const approveMutation = useApproveMaterialRequest();
  const rejectMutation = useRejectMaterialRequest();
  const markReadyMutation = useMarkReadyForPickup();
  const markPickedUpMutation = useMarkAsPickedUp();
  const [deliverRequest, setDeliverRequest] = useState<MaterialRequestWithItems | null>(null);

  if (!userProfile) {
    return (
      <MainLayout>
        <PageHeader title="Solicitudes de Materiales" />
        <Skeleton className="h-64" />
      </MainLayout>
    );
  }

  const isAdmin = (userProfile.role === 'admin' || userProfile.role === 'secretaria');
  const isSupervisor = userProfile.role === 'supervisor';
  const isBodeguero = userProfile.role === 'bodeguero';
  const isTechnician = userProfile.role === 'technician';

  // ============ TECHNICIAN VIEW ============
  if (isTechnician) {
    const handleMarkPickedUp = (request: MaterialRequestWithItems) => {
      markPickedUpMutation.mutate({
        requestId: request.id,
        pickedUpBy: userProfile.user_id,
      });
    };

    return (
      <MainLayout>
        <PageHeader
          title="Mis Solicitudes de Materiales"
          description="Crea y gestiona tus solicitudes de materiales"
          actions={
            <div className="flex flex-col sm:flex-row gap-2">
              <Button variant="outline" onClick={() => { setFormMode('tool'); setFormOpen(true); }} className="gap-2">
                <Wrench className="h-4 w-4" />
                Pedir herramientas
              </Button>
              <Button onClick={() => { setFormMode('material'); setFormOpen(true); }} className="gap-2">
                <Plus className="h-4 w-4" />
                Pedir materiales
              </Button>
            </div>
          }
        />

        <Tabs value={activeTab} onValueChange={setActiveTab} className="mt-6">
          <TabsList>
            <TabsTrigger value="pendientes">Pendientes</TabsTrigger>
            <TabsTrigger value="activas">Activas</TabsTrigger>
            <TabsTrigger value="rechazadas">Rechazadas</TabsTrigger>
          </TabsList>

          <TabsContent value="pendientes" className="mt-6">
            <MaterialRequestList
              status="pending"
              requester_id={userProfile.user_id}
              onViewDetails={(request) => {
                setSelectedRequest(request);
                setDetailOpen(true);
              }}
            />
          </TabsContent>

          <TabsContent value="activas" className="mt-6">
            {/* Mostrar solicitudes aprobadas */}
            <div className="space-y-6">
              <div>
                <h3 className="text-lg font-semibold mb-4">Aprobadas</h3>
                <MaterialRequestList
                  status="approved"
                  requester_id={userProfile.user_id}
                  onViewDetails={(request) => {
                    setSelectedRequest(request);
                    setDetailOpen(true);
                  }}
                />
              </div>

              <div className="border-t pt-6">
                <h3 className="text-lg font-semibold mb-1">Listo para Retiro</h3>
                <p className="text-sm text-muted-foreground mb-4">Pasa a bodega a buscarlo. El bodeguero registrará la entrega y ambos firmarán el comprobante.</p>
                <MaterialRequestList
                  status="approved"
                  requester_id={userProfile.user_id}
                  readyForPickup={true}
                  onMarkPickedUp={handleMarkPickedUp}
                  onViewDetails={(request) => {
                    setSelectedRequest(request);
                    setDetailOpen(true);
                  }}
                />
              </div>

              <div className="border-t pt-6">
                <h3 className="text-lg font-semibold mb-4">Retiradas</h3>
                <MaterialRequestList
                  status="returned"
                  requester_id={userProfile.user_id}
                  onViewDetails={(request) => {
                    setSelectedRequest(request);
                    setDetailOpen(true);
                  }}
                />
              </div>
            </div>
          </TabsContent>

          <TabsContent value="rechazadas" className="mt-6">
            <MaterialRequestList
              status="rejected"
              requester_id={userProfile.user_id}
              onViewDetails={(request) => {
                setSelectedRequest(request);
                setDetailOpen(true);
              }}
            />
          </TabsContent>
        </Tabs>

        <MaterialRequestForm
          open={formOpen}
          onOpenChange={setFormOpen}
          requesterId={userProfile.user_id}
          onSuccess={() => setActiveTab('pendientes')}
          mode={formMode}
        />

        <RequestDetailDialog
          request={selectedRequest}
          open={detailOpen}
          onOpenChange={setDetailOpen}
        />
      </MainLayout>
    );
  }

  // ============ SUPERVISOR VIEW ============
  if (isSupervisor) {
    const handleMarkPickedUp = (request: MaterialRequestWithItems) => {
      markPickedUpMutation.mutate({
        requestId: request.id,
        pickedUpBy: userProfile.user_id,
      });
    };

    return (
      <MainLayout>
        <PageHeader
          title="Mis Solicitudes de Materiales"
          description="Crea y gestiona tus solicitudes de materiales"
          actions={
            <div className="flex flex-col sm:flex-row gap-2">
              <Button variant="outline" onClick={() => { setFormMode('tool'); setFormOpen(true); }} className="gap-2">
                <Wrench className="h-4 w-4" />
                Pedir herramientas
              </Button>
              <Button onClick={() => { setFormMode('material'); setFormOpen(true); }} className="gap-2">
                <Plus className="h-4 w-4" />
                Pedir materiales
              </Button>
            </div>
          }
        />

        <Tabs value={activeTab} onValueChange={setActiveTab} className="mt-6">
          <TabsList>
            <TabsTrigger value="pendientes">Pendientes</TabsTrigger>
            <TabsTrigger value="activas">Activas</TabsTrigger>
            <TabsTrigger value="rechazadas">Rechazadas</TabsTrigger>
          </TabsList>

          <TabsContent value="pendientes" className="mt-6">
            <MaterialRequestList
              status="pending"
              requester_id={userProfile.user_id}
              onViewDetails={(request) => {
                setSelectedRequest(request);
                setDetailOpen(true);
              }}
            />
          </TabsContent>

          <TabsContent value="activas" className="mt-6">
            {/* Mostrar solicitudes aprobadas */}
            <div className="space-y-6">
              <div>
                <h3 className="text-lg font-semibold mb-4">Aprobadas</h3>
                <MaterialRequestList
                  status="approved"
                  requester_id={userProfile.user_id}
                  onViewDetails={(request) => {
                    setSelectedRequest(request);
                    setDetailOpen(true);
                  }}
                />
              </div>

              <div className="border-t pt-6">
                <h3 className="text-lg font-semibold mb-1">Listo para Retiro</h3>
                <p className="text-sm text-muted-foreground mb-4">Pasa a bodega a buscarlo. El bodeguero registrará la entrega y ambos firmarán el comprobante.</p>
                <MaterialRequestList
                  status="approved"
                  requester_id={userProfile.user_id}
                  readyForPickup={true}
                  onMarkPickedUp={handleMarkPickedUp}
                  onViewDetails={(request) => {
                    setSelectedRequest(request);
                    setDetailOpen(true);
                  }}
                />
              </div>

              <div className="border-t pt-6">
                <h3 className="text-lg font-semibold mb-4">Retiradas</h3>
                <MaterialRequestList
                  status="returned"
                  requester_id={userProfile.user_id}
                  onViewDetails={(request) => {
                    setSelectedRequest(request);
                    setDetailOpen(true);
                  }}
                />
              </div>
            </div>
          </TabsContent>

          <TabsContent value="rechazadas" className="mt-6">
            <MaterialRequestList
              status="rejected"
              requester_id={userProfile.user_id}
              onViewDetails={(request) => {
                setSelectedRequest(request);
                setDetailOpen(true);
              }}
            />
          </TabsContent>
        </Tabs>

        <MaterialRequestForm
          open={formOpen}
          onOpenChange={setFormOpen}
          requesterId={userProfile.user_id}
          onSuccess={() => setActiveTab('pendientes')}
          mode={formMode}
        />

        <RequestDetailDialog
          request={selectedRequest}
          open={detailOpen}
          onOpenChange={setDetailOpen}
        />
      </MainLayout>
    );
  }

  // ============ ADMIN VIEW ============
  if (isAdmin) {
    const handleApprove = async (request: MaterialRequestWithItems, comment?: string) => {
      try {
        await approveMutation.mutateAsync({
          requestId: request.id,
          approvedBy: userProfile.user_id,
          comment,
        });
        playNotificationSound();
        setDetailOpen(false);
        setSelectedRequest(null);
      } catch (error) {
        console.error('Error al aprobar:', error);
      }
    };

    const handleReject = async (request: MaterialRequestWithItems, comment?: string) => {
      try {
        await rejectMutation.mutateAsync({
          requestId: request.id,
          rejectedBy: userProfile.user_id,
          comment,
        });
        playNotificationSound();
        setDetailOpen(false);
        setSelectedRequest(null);
      } catch (error) {
        console.error('Error al rechazar:', error);
      }
    };

    return (
      <MainLayout>
        <PageHeader
          title="Panel de Aprobaciones"
          description={canCreate ? 'Aprueba las solicitudes de los demás y pide lo que necesites' : 'Revisa y aprueba las solicitudes de materiales pendientes'}
          actions={canCreate ? (
            <div className="flex flex-col sm:flex-row gap-2">
              <Button variant="outline" onClick={() => { setFormMode('tool'); setFormOpen(true); }} className="gap-2">
                <Wrench className="h-4 w-4" />
                Pedir herramientas
              </Button>
              <Button onClick={() => { setFormMode('material'); setFormOpen(true); }} className="gap-2">
                <Plus className="h-4 w-4" />
                Pedir materiales
              </Button>
            </div>
          ) : undefined}
        />

        <Alert className="mt-6 bg-blue-50 border-blue-200">
          <FileText className="h-4 w-4 text-blue-600" />
          <AlertDescription className="text-blue-800">
            Tienes que aprobar las solicitudes para que se descuente automáticamente el stock disponible.
          </AlertDescription>
        </Alert>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="mt-6">
          <TabsList>
            <TabsTrigger value="pendientes">Pendientes</TabsTrigger>
            <TabsTrigger value="aprobadas">Por preparar</TabsTrigger>
            <TabsTrigger value="rechazadas">Rechazadas</TabsTrigger>
            <TabsTrigger value="despachadas">Listo para Retiro</TabsTrigger>
            <TabsTrigger value="retiradas">Retiradas</TabsTrigger>
            {canCreate && <TabsTrigger value="mias">Mis solicitudes</TabsTrigger>}
          </TabsList>

          {canCreate && (
            <TabsContent value="mias" className="mt-6">
              <p className="text-base text-muted-foreground mb-4">Lo que pediste tú. Lo aprueba el administrador y te llega un aviso.</p>
              <MaterialRequestList
                requester_id={userProfile.user_id}
                onViewDetails={(request) => {
                  setSelectedRequest(request);
                  setDetailOpen(true);
                }}
              />
            </TabsContent>
          )}

          <TabsContent value="pendientes" className="mt-6">
            <MaterialRequestList
              status="pending"
              onApprove={(request) => {
                setSelectedRequest(request);
                setDetailOpen(true);
              }}
              onReject={(request) => {
                setSelectedRequest(request);
                setDetailOpen(true);
              }}
              onViewDetails={(request) => {
                setSelectedRequest(request);
                setDetailOpen(true);
              }}
              showApprovalButtons={true}
            />
          </TabsContent>

          <TabsContent value="aprobadas" className="mt-6">
            {/* Si el bodeguero no está, el jefe o la secretaria también prepara y entrega */}
            <MaterialRequestList
              status="approved"
              readyForPickup={false}
              showReadyButton={true}
              onMarkReady={async (request) => {
                try {
                  await markReadyMutation.mutateAsync({ requestId: request.id, markedBy: userProfile.user_id });
                  playNotificationSound();
                } catch (error) {
                  console.error('Error al marcar como listo:', error);
                }
              }}
              onViewDetails={(request) => {
                setSelectedRequest(request);
                setDetailOpen(true);
              }}
            />
          </TabsContent>

          <TabsContent value="rechazadas" className="mt-6">
            <MaterialRequestList
              status="rejected"
              onViewDetails={(request) => {
                setSelectedRequest(request);
                setDetailOpen(true);
              }}
            />
          </TabsContent>

          <TabsContent value="despachadas" className="mt-6">
            <MaterialRequestList
              status="approved"
              readyForPickup={true}
              showDeliverButton={true}
              onDeliver={(request) => setDeliverRequest(request)}
              onViewDetails={(request) => {
                setSelectedRequest(request);
                setDetailOpen(true);
              }}
            />
          </TabsContent>

          <TabsContent value="retiradas" className="mt-6">
            <MaterialRequestList
              status="returned"
              onViewDetails={(request) => {
                setSelectedRequest(request);
                setDetailOpen(true);
              }}
            />
          </TabsContent>
        </Tabs>

        <RequestDetailDialog
          request={selectedRequest}
          open={detailOpen}
          onOpenChange={setDetailOpen}
          onApprove={(comment) => selectedRequest && handleApprove(selectedRequest, comment)}
          onReject={(comment) => selectedRequest && handleReject(selectedRequest, comment)}
          isLoading={approveMutation.isPending || rejectMutation.isPending}
          showApprovalButtons={selectedRequest?.status === 'pending' && (userProfile.role === 'admin' || selectedRequest.requester_id !== userProfile.user_id)}
        />

        {canCreate && (
          <MaterialRequestForm
            open={formOpen}
            onOpenChange={setFormOpen}
            requesterId={userProfile.user_id}
            onSuccess={() => setActiveTab('mias')}
            mode={formMode}
          />
        )}

        <DeliveryDialog
          request={deliverRequest}
          open={!!deliverRequest}
          onOpenChange={(o) => !o && setDeliverRequest(null)}
        />
      </MainLayout>
    );
  }

  // ============ BODEGUERO VIEW ============
  if (isBodeguero) {
    const handleMarkReady = async (request: MaterialRequestWithItems) => {
      try {
        await markReadyMutation.mutateAsync({
          requestId: request.id,
          markedBy: userProfile.user_id,
        });
        playNotificationSound();
        setDetailOpen(false);
        setSelectedRequest(null);
      } catch (error) {
        console.error('Error al marcar como listo:', error);
      }
    };

    return (
      <MainLayout>
        <PageHeader
          title="Despacho de Solicitudes"
          description="Prepara las solicitudes aprobadas y registra la entrega con firma"
        />

        <Tabs value={['aprobadas', 'listos', 'entregadas'].includes(activeTab) ? activeTab : 'aprobadas'} onValueChange={setActiveTab} className="mt-6">
          <TabsList>
            <TabsTrigger value="aprobadas">Por Marcar</TabsTrigger>
            <TabsTrigger value="listos">Listo para Entregar</TabsTrigger>
            <TabsTrigger value="entregadas">Entregadas</TabsTrigger>
          </TabsList>

          <TabsContent value="aprobadas" className="mt-6">
            <MaterialRequestList
              status="approved"
              readyForPickup={false}
              onMarkReady={(request) => {
                handleMarkReady(request);
              }}
              onViewDetails={(request) => {
                setSelectedRequest(request);
                setDetailOpen(true);
              }}
              showReadyButton={true}
            />
          </TabsContent>

          <TabsContent value="listos" className="mt-6">
            <MaterialRequestList
              status="approved"
              readyForPickup={true}
              showDeliverButton={true}
              onDeliver={(request) => setDeliverRequest(request)}
              onViewDetails={(request) => {
                setSelectedRequest(request);
                setDetailOpen(true);
              }}
            />
          </TabsContent>

          <TabsContent value="entregadas" className="mt-6">
            <MaterialRequestList
              status="returned"
              onViewDetails={(request) => {
                setSelectedRequest(request);
                setDetailOpen(true);
              }}
            />
          </TabsContent>
        </Tabs>

        <RequestDetailDialog
          request={selectedRequest}
          open={detailOpen}
          onOpenChange={setDetailOpen}
          isLoading={markReadyMutation.isPending}
        />

        <DeliveryDialog
          request={deliverRequest}
          open={!!deliverRequest}
          onOpenChange={(o) => !o && setDeliverRequest(null)}
        />
      </MainLayout>
    );
  }

  // ============ DEFAULT VIEW (other roles) ============
  return (
    <MainLayout>
      <PageHeader
        title="Solicitudes de Materiales"
        description="No tienes permiso para acceder a esta sección"
      />

      <Alert className="mt-6 bg-amber-50 border-amber-200">
        <FileText className="h-4 w-4 text-amber-600" />
        <AlertDescription className="text-amber-800">
          Tu rol no tiene acceso a la gestión de solicitudes de materiales. Contacta al administrador si crees que esto es un error.
        </AlertDescription>
      </Alert>
    </MainLayout>
  );
}
