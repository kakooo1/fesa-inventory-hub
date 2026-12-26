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
import { Check, X, RotateCcw, Undo2, PencilRuler, Scale, MessageSquare, FileDown, Loader2, Pencil } from 'lucide-react';
import { MaterialRequestForm } from './MaterialRequestForm';
import { useEffect, useState } from 'react';
import { Textarea } from '@/components/ui/textarea';
import { MaterialRequestWithItems, useCommentMaterialRequest, useRequestLoans } from '@/hooks/useDatabase';
import { ReturnLoanDialog, fmtQty } from './ReturnLoanDialog';
import { CorrectDialog, useRequestCorrections } from './CorrectDialog';
import { WeighDialog } from './WeighDialog';
import { cylinderOut, isRefrigerant } from '@/lib/refrigerant';
import { SurplusDialog } from './SurplusDialog';
import { surplusOf, useRequestReturns } from '@/hooks/useSurplus';
import { useAuth } from '@/contexts/AuthContext';
import { getReturnState } from './requestReturnState';
import { downloadReceiptForRequest } from './receiptFromRequest';
import { requestNo } from '@/lib/requestNo';
import { toast } from 'sonner';

interface RequestDetailDialogProps {
  request: MaterialRequestWithItems | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Reciben el comentario del jefe, si escribió uno. */
  onApprove?: (comment?: string) => void;
  onReject?: (comment?: string) => void;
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
  const [surplusOpen, setSurplusOpen] = useState(false);
  const [weighOpen, setWeighOpen] = useState(false);
  const [correctOpen, setCorrectOpen] = useState(false);
  const { data: corrections = [] } = useRequestCorrections(open && ['approved', 'returned'].includes(request?.status || '') ? request?.id : null);
  const { data: returns = [] } = useRequestReturns(open && request?.status === 'returned' ? request.id : null);

  // Comentario del jefe: al decidir va junto con el aviso; después se puede agregar o corregir
  const isBoss = userProfile?.role === 'admin' || userProfile?.role === 'secretaria';
  const commentMutation = useCommentMaterialRequest();
  const [comment, setComment] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [commenting, setCommenting] = useState(false);
  useEffect(() => {
    if (!open) return;
    setComment(request?.admin_comment || '');
    setSaved(request?.admin_comment || null);
    setCommenting(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, request?.id]);

  if (!request) return null;

  const deciding = showApprovalButtons && request.status === 'pending';
  const sendComment = async () => {
    try {
      await commentMutation.mutateAsync({ requestId: request.id, comment });
      setSaved(comment.trim() || null);
      setCommenting(false);
    } catch { /* el aviso de error ya se mostró */ }
  };

  // Sobrante: solo lo entregado que no es préstamo y aún puede volver
  const surplus = (item: NonNullable<MaterialRequestWithItems['material_request_items']>[number]) =>
    surplusOf(item.id, Number(item.quantity_approved ?? item.quantity_requested), returns);
  const canSurplus = request.status === 'returned' && !!userProfile
    && (canMarkReturned || userProfile.user_id === request.requester_id)
    && (request.material_request_items || []).some(i => i.weight_out == null && !loans.some(l => l.item_id === i.material_id) && surplus(i).max > 0);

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
      const st = getReturnState(loans, request.material_request_items || []);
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
          {/* Bombona afuera: lo primero que se ve, con el botón para cerrarla */}
          {request.status === 'returned' && (request.material_request_items || []).some(cylinderOut) && (
            <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-amber-950 space-y-3">
              <p className="text-lg font-bold">Falta que vuelva la bombona</p>
              {canMarkReturned ? (
                <>
                  <p>Cuando la traigan, pésala y anota el peso aquí.</p>
                  <Button size="lg" className="w-full gap-2" onClick={() => setWeighOpen(true)}>
                    <Scale className="h-5 w-5" /> Pesar bombona
                  </Button>
                </>
              ) : (
                <p>Cuando se termine de usar, hay que llevarla a bodega para pesarla.</p>
              )}
            </div>
          )}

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
                        {corrections.filter(c => c.request_item_id === item.id).map(c => (
                          <span key={c.id} className="block text-sm text-muted-foreground">
                            Corregido de {fmtQty(c.old_used)} a {fmtQty(c.new_used)} por {c.corrected_by_name?.trim() || 'bodega'} el {format(new Date(c.created_at), 'dd/MM HH:mm', { locale: es })}
                            {c.reason && `: ${c.reason}`}
                          </span>
                        ))}
                        {item.weight_out != null && (
                          <span className={`block text-sm font-medium ${cylinderOut(item) ? 'text-amber-800' : 'text-green-800'}`}>
                            Bombona salió con {fmtQty(item.weight_out)} kg
                            {cylinderOut(item) ? ': falta que vuelva para pesarla'
                              : `${item.weight_in != null ? ` · volvió con ${fmtQty(item.weight_in)} kg` : ' · no volvió'} · usado ${fmtQty(item.used_kg)} kg`}
                          </span>
                        )}
                        {request.status === 'returned' && surplus(item).back > 0 && (
                          <span className="block text-sm font-medium text-green-800">
                            Devolvió {fmtQty(surplus(item).back)} · usado {fmtQty(surplus(item).max)}
                          </span>
                        )}
                        {request.status === 'returned' && surplus(item).pending > 0 && (
                          <span className="block text-sm font-medium text-amber-800">
                            Avisó que devuelve {fmtQty(surplus(item).pending)}: falta que bodega lo reciba
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-center font-medium">
                        {fmtQty(item.quantity_requested)}{isRefrigerant(item.inventory_items?.name) && ' kg'}
                      </td>
                      <td className="px-3 py-2 text-center">
                        {item.quantity_approved !== null ? `${fmtQty(item.quantity_approved)}${isRefrigerant(item.inventory_items?.name) ? ' kg' : ''}` : '-'}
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

          {/* Comentario del jefe */}
          {saved && !commenting && !deciding && (
            <div>
              <h3 className="font-semibold mb-2">Comentario de {((saved === request.admin_comment ? request.admin_comment_by : userProfile?.name) || 'administración').trim()}</h3>
              <p className="p-3 rounded-lg border border-blue-200 bg-blue-50 text-blue-950 whitespace-pre-wrap break-words">{saved}</p>
            </div>
          )}
          {isBoss && (deciding || commenting) && (
            <div>
              <label htmlFor="admin-comment" className="block font-semibold mb-2">
                Comentario para {(request as unknown as { profiles?: { name?: string } }).profiles?.name?.trim() || 'quien pidió'} (opcional)
              </label>
              <Textarea
                id="admin-comment"
                rows={3}
                maxLength={500}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Ej: Te la acepté, pero trata de ocupar bien el material."
              />
              {deciding ? (
                <p className="text-sm text-muted-foreground mt-1">Le llega junto con el aviso de aprobada o rechazada.</p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" onClick={sendComment} disabled={commentMutation.isPending || comment.trim() === (saved || '')}>Enviar comentario</Button>
                  <Button size="sm" variant="outline" onClick={() => { setComment(saved || ''); setCommenting(false); }}>Cancelar</Button>
                </div>
              )}
            </div>
          )}
          {isBoss && !deciding && !commenting && (
            <Button variant="outline" size="sm" className="gap-2" onClick={() => setCommenting(true)}>
              <MessageSquare className="h-4 w-4" /> {saved ? 'Cambiar comentario' : 'Agregar comentario'}
            </Button>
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

            {canMarkReturned && ['approved', 'returned'].includes(request.status) && (
              <Button variant="outline" className="gap-2" onClick={() => setCorrectOpen(true)}>
                <PencilRuler className="h-4 w-4" /> Corregir cantidades
              </Button>
            )}

            {canSurplus && (
              <Button className="gap-2" onClick={() => setSurplusOpen(true)}>
                <Undo2 className="h-4 w-4" />
                {canMarkReturned ? 'Recibir sobrante' : 'Devolver sobrante'}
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
                  onClick={() => onReject?.(comment)}
                  disabled={isLoading}
                  className="gap-2"
                >
                  <X className="h-4 w-4" />
                  Rechazar
                </Button>
                <Button
                  onClick={() => onApprove?.(comment)}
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
      <CorrectDialog request={request} open={correctOpen} onOpenChange={setCorrectOpen} onSaved={() => onOpenChange(false)} />
      <WeighDialog request={request} open={weighOpen} onOpenChange={setWeighOpen} onSaved={() => onOpenChange(false)} />
      <SurplusDialog request={request} open={surplusOpen} onOpenChange={setSurplusOpen} receive={canMarkReturned} />
      <ReturnLoanDialog loan={returning} open={!!returning} onOpenChange={(o) => !o && setReturning(null)} />
    </Dialog>
  );
};
