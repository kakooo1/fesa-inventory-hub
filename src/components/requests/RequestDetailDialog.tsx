import React from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Check, X, RotateCcw, FileDown, Loader2, Pencil } from 'lucide-react';
import { MaterialRequestForm } from './MaterialRequestForm';
import { useState } from 'react';
import { MaterialRequestWithItems, useRequestLoans } from '@/hooks/useDatabase';
import { ReturnLoanDialog, fmtQty } from './ReturnLoanDialog';
import { useAuth } from '@/contexts/AuthContext';
import { getReturnState } from './requestReturnState';
import { downloadReceiptForRequest } from './receiptFromRequest';
import { requestNo } from '@/lib/requestNo';
import { toast } from 'sonner';

interface RequestDetailDialogProps {
  request: MaterialRequestWithItems | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApprove?: () => void;
  onReject?: () => void;
  onDispatch?: () => void;
  isLoading?: boolean;
  showApprovalButtons?: boolean;
  showDispatchButtons?: boolean;
}

export const RequestDetailDialog: React.FC<RequestDetailDialogProps> = ({
  request,
  open,
  onOpenChange,
  onApprove,
  onReject,
  onDispatch,
  isLoading = false,
  showApprovalButtons = false,
  showDispatchButtons = false,
}) => {
  const { userProfile } = useAuth();
  const { data: loans = [] } = useRequestLoans(request?.id);
  const [returning, setReturning] = useState<(typeof loans)[number] | null>(null);
  const canMarkReturned = (userProfile?.role === 'admin' || userProfile?.role === 'secretaria') || userProfile?.role === 'bodeguero';
  const [downloading, setDownloading] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  if (!request) return null;

  const fmtDay = (d?: string | null) =>
    d ? format(new Date(`${d}T12:00:00`), 'dd/MM/yyyy', { locale: es }) : 'Sin fecha';

  const handleMarkReturned = (loan: (typeof loans)[number]) => setReturning(loan);

  const getStatusBadge = (status: string) => {
    const variants: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
      pending: 'outline',
      approved: 'secondary',
      rejected: 'destructive',
      dispatched: 'default',
      completed: 'default',
    };

    const labels: Record<string, string> = {
      pending: 'Esperando aprobación',
      approved: 'Aprobada, en preparación',
      rejected: 'Rechazada',
      dispatched: 'Despachada',
      completed: 'Completada',
    };

    if (status === 'returned') {
      const st = getReturnState(loans);
      return <Badge className={st.className}>{st.label}</Badge>;
    }

    return (
      <Badge variant={variants[status] || 'outline'}>
        {labels[status] || status}
      </Badge>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Solicitud N° {requestNo(request)}</DialogTitle>
        </DialogHeader>

        <div className="space-y-6">
          {/* Header Info */}
          <div className="grid grid-cols-2 gap-4 p-4 bg-muted/30 rounded-lg">
            <div>
              <p className="text-xs text-muted-foreground mb-1">Solicitante</p>
              <p className="font-semibold">{(request as any).profiles?.name || 'Desconocido'}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground mb-1">Estado</p>
              <div>{getStatusBadge(request.status)}</div>
            </div>
            <div>
              <p className="text-xs text-muted-foreground mb-1">Fecha de Solicitud</p>
              <p className="text-sm">
                {format(new Date(request.request_date), 'dd/MM/yyyy HH:mm', { locale: es })}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground mb-1">N° tarea 2Workers</p>
              <p className="text-sm font-semibold">{request.task_number || '-'}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground mb-1">Lo necesita para</p>
              <p className="text-sm">{fmtDay(request.needed_by)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground mb-1">Fecha de devolución</p>
              <p className="text-sm">{fmtDay(request.expected_return)}</p>
            </div>
            {request.approved_date && (
              <div>
                <p className="text-xs text-muted-foreground mb-1">Fecha de Aprobación</p>
                <p className="text-sm">
                  {format(new Date(request.approved_date), 'dd/MM/yyyy HH:mm', { locale: es })}
                </p>
              </div>
            )}
          </div>

          {/* Materials Table */}
          <div>
            <h3 className="font-semibold mb-3">Materiales Solicitados</h3>
            <div className="border rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 border-b">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Material</th>
                    <th className="px-3 py-2 text-center font-medium">Solicitado</th>
                    <th className="px-3 py-2 text-center font-medium">Aprobado</th>
                  </tr>
                </thead>
                <tbody>
                  {request.material_request_items?.map((item) => (
                    <tr key={item.id} className="border-b hover:bg-muted/20">
                      <td className="px-3 py-2">
                        {item.inventory_items?.name || 'Desconocido'}
                        {item.is_exchange && (
                          <span className="block text-sm text-blue-800">
                            Cambio por desgaste
                            {request.status === 'returned' && (item.old_tool_received ? ' · entregó la gastada' : ' · no entregó la gastada')}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-center font-medium">
                        {item.quantity_requested}
                      </td>
                      <td className="px-3 py-2 text-center">
                        {item.quantity_approved !== null ? item.quantity_approved : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Herramientas prestadas */}
          {loans.length > 0 && (
            <div>
              <h3 className="font-semibold mb-3">Para devolver</h3>
              <div className="border rounded-lg overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 border-b">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">Artículo</th>
                      <th className="px-3 py-2 text-center font-medium">Cant.</th>
                      <th className="px-3 py-2 text-left font-medium">Devolver antes de</th>
                      <th className="px-3 py-2 text-left font-medium">Estado</th>
                      {canMarkReturned && <th className="px-3 py-2" />}
                    </tr>
                  </thead>
                  <tbody>
                    {loans.map((loan) => {
                      const overdue = !loan.returned_at && new Date(loan.expected_return) < new Date();
                      return (
                        <tr key={loan.id} className="border-b last:border-0">
                          <td className="px-3 py-2">{loan.item?.name || 'Desconocida'}</td>
                          <td className="px-3 py-2 text-center">{fmtQty(loan.quantity)}</td>
                          <td className="px-3 py-2">
                            {format(new Date(loan.expected_return), 'dd/MM/yyyy', { locale: es })}
                          </td>
                          <td className="px-3 py-2">
                            {loan.returned_at ? (
                              <Badge className="bg-green-100 text-green-800">
                                {loan.returned_quantity != null && Number(loan.returned_quantity) < Number(loan.quantity)
                                  ? `Devolvió ${fmtQty(loan.returned_quantity)} · ${fmtQty(Number(loan.quantity) - Number(loan.returned_quantity))} usado`
                                  : 'Devuelto'}{' '}
                                {format(new Date(loan.returned_at), 'dd/MM HH:mm', { locale: es })}
                              </Badge>
                            ) : overdue ? (
                              <Badge className="bg-red-100 text-red-800">Vencida</Badge>
                            ) : (
                              <Badge className="bg-amber-100 text-amber-800">Pendiente</Badge>
                            )}
                          </td>
                          {canMarkReturned && (
                            <td className="px-3 py-2 text-right">
                              {!loan.returned_at && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="gap-1"
                                  onClick={() => handleMarkReturned(loan)}
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                  Marcar devuelto
                                </Button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Notes */}
          {request.notes && (
            <div>
              <h3 className="font-semibold mb-2">Notas</h3>
              <p className="text-sm text-muted-foreground p-3 bg-muted/30 rounded-lg">
                {request.notes}
              </p>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap justify-end gap-2 pt-4 border-t">
            {request.status === 'returned' && (
              <Button
                variant="outline"
                className="gap-2 mr-auto"
                disabled={downloading}
                onClick={async () => {
                  setDownloading(true);
                  try {
                    await downloadReceiptForRequest(request);
                    toast.success('Comprobante descargado. Revisa tu carpeta de Descargas.');
                  } catch (e) {
                    toast.error('No se pudo generar el comprobante: ' + (e instanceof Error ? e.message : String(e)));
                  } finally {
                    setDownloading(false);
                  }
                }}
              >
                {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
                Descargar comprobante
              </Button>
            )}

            {request.status === 'pending' && userProfile && (userProfile.user_id === request.requester_id || ['admin', 'secretaria', 'bodeguero'].includes(userProfile.role)) && (
              <Button variant="outline" className="gap-2 mr-auto" onClick={() => setEditOpen(true)}>
                <Pencil className="h-4 w-4" />
                Modificar solicitud
              </Button>
            )}

            {showApprovalButtons && request.status === 'pending' && (
              <>
                <Button
                  variant="destructive"
                  onClick={onReject}
                  disabled={isLoading}
                  className="gap-2"
                >
                  <X className="h-4 w-4" />
                  Rechazar
                </Button>
                <Button
                  onClick={onApprove}
                  disabled={isLoading}
                  className="gap-2"
                >
                  <Check className="h-4 w-4" />
                  Aprobar
                </Button>
              </>
            )}

            {showDispatchButtons && request.status === 'approved' && (
              <Button
                onClick={onDispatch}
                disabled={isLoading}
                className="gap-2"
              >
                <Check className="h-4 w-4" />
                Despachar
              </Button>
            )}

            {!showApprovalButtons && !showDispatchButtons && (
              <Button
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                Cerrar
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
      <MaterialRequestForm
        open={editOpen}
        onOpenChange={setEditOpen}
        requesterId={request.requester_id}
        editing={request}
        mode={(request.material_request_items || []).some(i => i.inventory_items?.category === 'tool' || i.inventory_items?.returnable) ? 'tool' : 'material'}
        onSuccess={() => onOpenChange(false)}
      />
      <ReturnLoanDialog loan={returning} open={!!returning} onOpenChange={(o) => !o && setReturning(null)} />
    </Dialog>
  );
};
