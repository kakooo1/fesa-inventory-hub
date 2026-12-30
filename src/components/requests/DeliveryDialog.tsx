import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { FileCheck2, Loader2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useMarkAsPickedUp, type MaterialRequestWithItems } from '@/hooks/useDatabase';
import { SignaturePad } from './SignaturePad';
import { KiloInput } from './KiloInput';
import { fmtQty } from './ReturnLoanDialog';
import { isRefrigerant } from '@/lib/refrigerant';
import { LoanOrExchange } from './LoanOrExchange';
import { Checkbox } from '@/components/ui/checkbox';
import { showReceiptForRequest } from './receiptFromRequest';

interface DeliveryDialogProps {
  request: MaterialRequestWithItems | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelivered?: (request: MaterialRequestWithItems) => void;
}

/** El bodeguero entrega los materiales: ambos firman y se genera el comprobante en PDF. */
export function DeliveryDialog({ request, open, onOpenChange, onDelivered }: DeliveryDialogProps) {
  const { userProfile } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const markPickedUp = useMarkAsPickedUp();

  const requesterName = (request as unknown as { profiles?: { name?: string } } | null)?.profiles?.name || '';
  const [receiverName, setReceiverName] = useState(requesterName);
  const [receiverSig, setReceiverSig] = useState<string | null>(null);
  const [delivererSig, setDelivererSig] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Por herramienta: ¿es cambio? ¿entregó la gastada?
  const [exchange, setExchange] = useState<Record<string, boolean>>({});
  const [oldReceived, setOldReceived] = useState<Record<string, boolean>>({});
  const [dueDate, setDueDate] = useState('');
  // Refrigerante: peso de cada bombona al salir
  const [weights, setWeights] = useState<Record<string, number>>({});
  // Reinicia las firmas cada vez que se abre para otra solicitud
  const [padKey, setPadKey] = useState(0);

  useEffect(() => {
    if (open) {
      setReceiverName(requesterName);
      setReceiverSig(null);
      setDelivererSig(null);
      setPadKey(k => k + 1);
      setExchange(Object.fromEntries((request?.material_request_items || []).map(it => [it.id, !!it.is_exchange])));
      setOldReceived({});
      setWeights({});
      setDueDate(request?.expected_return || new Date(Date.now() + 7 * 86400000).toLocaleDateString('en-CA'));
    }
    // Solo al abrir o cambiar de solicitud, para no borrar lo que ya se marcó o firmó
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, request?.id, requesterName]);

  if (!request) return null;

  const items = (request.material_request_items || []).filter(
    it => (it.quantity_approved ?? it.quantity_requested) > 0
  );
  const isTool = (it: (typeof items)[number]) => it.inventory_items?.category === 'tool' || !!it.inventory_items?.returnable;
  const tools = items.filter(isTool);
  const gases = items.filter(it => isRefrigerant(it.inventory_items?.name));
  const gasOk = gases.every(it => weights[it.id] > 0 && weights[it.id] <= 500);
  const hasLoans = tools.some(it => !exchange[it.id]);
  const returnDay = dueDate ? format(new Date(`${dueDate}T12:00:00`), "EEEE d 'de' MMMM", { locale: es }) : null;

  const canConfirm = !!receiverName.trim() && !!receiverSig && !!delivererSig && (!hasLoans || !!dueDate) && gasOk && !saving;

  const handleConfirm = async () => {
    if (!userProfile) return;
    setSaving(true);
    try {
      // 1) Registrar la entrega (crea los préstamos de herramientas una sola vez)
      await markPickedUp.mutateAsync({
        requestId: request.id,
        pickedUpBy: userProfile.user_id,
        items: [
          ...tools.map(it => ({ id: it.id, is_exchange: !!exchange[it.id], old_tool_received: !!oldReceived[it.id] })),
          ...gases.filter(it => !tools.includes(it)).map(it => ({ id: it.id, is_exchange: false, old_tool_received: false, weight_out: weights[it.id] })),
        ],
        expectedReturn: hasLoans ? dueDate : null,
      });

      // 2) Guardar las firmas para poder volver a generar el comprobante
      const { error } = await supabase
        .from('material_requests')
        .update({
          receiver_name: receiverName.trim(),
          receiver_signature: receiverSig,
          deliverer_signature: delivererSig,
        } as never)
        .eq('id', request.id);
      if (error) console.error('No se pudieron guardar las firmas:', error.message);

      queryClient.invalidateQueries({ queryKey: ['material-requests'] });
      toast({ title: 'Entrega registrada' });
      onOpenChange(false);
      onDelivered?.(request);

      // 3) Mostrar el comprobante. Si falla, la entrega ya quedó registrada
      try {
        await showReceiptForRequest({
          ...request,
          material_request_items: (request.material_request_items || []).map(it => ({
            ...it,
            is_exchange: !!exchange[it.id],
            old_tool_received: exchange[it.id] ? !!oldReceived[it.id] : null,
            weight_out: weights[it.id] ?? null,
          })),
          status: 'returned',
          picked_up_by: userProfile.user_id,
          picked_up_at: new Date().toISOString(),
          receiver_name: receiverName.trim(),
          receiver_signature: receiverSig,
          deliverer_signature: delivererSig,
        });
      } catch (e) {
        console.error('Comprobante:', e);
        toast({ title: 'La entrega quedó registrada', description: 'No se pudo mostrar el comprobante. Ábrelo desde la solicitud con “Ver comprobante”.', variant: 'destructive' });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Error desconocido';
      toast({ title: 'No se pudo registrar la entrega', description: msg, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="sm:max-w-[640px] max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-xl">Entregar materiales</DialogTitle>
          <DialogDescription>
            Revisa lo que se entrega, pide la firma de quien recibe y firma tú como bodega.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {/* Qué se entrega */}
          <div className="border rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 border-b">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Material</th>
                  <th className="px-3 py-2 text-center font-medium">Cantidad</th>
                  <th className="px-3 py-2 text-left font-medium">Tipo</th>
                </tr>
              </thead>
              <tbody>
                {items.map(it => (
                  <tr key={it.id} className="border-b last:border-0">
                    <td className="px-3 py-2">{it.inventory_items?.name || 'Desconocido'}</td>
                    <td className="px-3 py-2 text-center">
                      {fmtQty(it.quantity_approved ?? it.quantity_requested)} {gases.includes(it) ? 'kg' : it.inventory_items?.unit}
                    </td>
                    <td className="px-3 py-2">
                      {isTool(it) && exchange[it.id] ? (
                        <Badge className="bg-blue-100 text-blue-800">Cambio</Badge>
                      ) : isTool(it) ? (
                        <Badge className="bg-amber-100 text-amber-800">Préstamo</Badge>
                      ) : gases.includes(it) ? (
                        <Badge className="bg-sky-100 text-sky-900">Se pesa</Badge>
                      ) : (
                        <Badge variant="outline">Consumo</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {gases.length > 0 && (
            <div className="space-y-3">
              <p className="text-base font-semibold">Pesa la bombona antes de entregarla</p>
              {gases.map(it => (
                <div key={it.id} className="rounded-lg border-2 border-sky-300 bg-sky-50 p-3 space-y-2 text-sky-950">
                  <p className="font-medium break-words">{it.inventory_items?.name} · pidió {fmtQty(it.quantity_approved ?? it.quantity_requested)} kg</p>
                  <div className="flex items-center gap-3">
                    <label htmlFor={`out-${it.id}`} className="font-medium">Peso al salir</label>
                    <div className="w-36"><KiloInput key={padKey} id={`out-${it.id}`} value={0} onChange={v => setWeights(p => ({ ...p, [it.id]: v }))} /></div>
                  </div>
                  <p className="text-sm">Anota lo que marca la pesa, con bombona y todo. Al volver se pesa de nuevo y se calcula lo usado.</p>
                </div>
              ))}
            </div>
          )}

          {tools.length > 0 && (
            <div className="space-y-3">
              <p className="text-base font-semibold">¿Se devuelve o es cambio?</p>
              {tools.map(it => (
                <div key={it.id} className="rounded-lg border p-3 space-y-2">
                  <p className="font-medium break-words">{it.inventory_items?.name || 'Herramienta'}</p>
                  <LoanOrExchange
                    staff
                    value={!!exchange[it.id]}
                    onChange={(v) => setExchange(p => ({ ...p, [it.id]: v }))}
                    name={it.inventory_items?.name}
                  />
                  {exchange[it.id] && (
                    <label className="flex items-center gap-3 min-h-11 cursor-pointer">
                      <Checkbox
                        className="h-6 w-6"
                        checked={!!oldReceived[it.id]}
                        onCheckedChange={(c) => setOldReceived(p => ({ ...p, [it.id]: c === true }))}
                      />
                      <span>Entregó la herramienta gastada</span>
                    </label>
                  )}
                </div>
              ))}
              {hasLoans && (
                <div>
                  <label className="block text-sm font-medium mb-1.5" htmlFor="due-date">Devolver a más tardar</label>
                  <Input id="due-date" type="date" value={dueDate} min={new Date().toLocaleDateString('en-CA')} onChange={(e) => setDueDate(e.target.value)} className="max-w-[260px]" />
                  {returnDay && <p className="text-sm text-muted-foreground mt-1">Las prestadas se devuelven el {returnDay}.</p>}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium mb-1.5">Nombre de quien recibe</label>
            <Input
              value={receiverName}
              onChange={(e) => setReceiverName(e.target.value)}
              className="h-11 text-base"
              placeholder="Nombre y apellido"
            />
            <p className="text-xs text-muted-foreground mt-1">Cámbialo si retira otra persona en nombre del solicitante.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <SignaturePad key={`r${padKey}`} label="Firma de quien recibe" onChange={setReceiverSig} />
            <SignaturePad key={`d${padKey}`} label={`Firma de bodega (${userProfile?.name || ''})`} onChange={setDelivererSig} />
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving} className="h-11">
              Cancelar
            </Button>
            <Button type="button" onClick={handleConfirm} disabled={!canConfirm} className="h-11 gap-2">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileCheck2 className="h-4 w-4" />}
              Confirmar entrega
            </Button>
          </div>
          {!canConfirm && !saving && (
            <p className="text-xs text-muted-foreground text-right -mt-2">
              Para confirmar faltan: {[
                !receiverName.trim() && 'nombre',
                !receiverSig && 'firma de quien recibe',
                !delivererSig && 'firma de bodega',
                hasLoans && !dueDate && 'fecha de devolución',
                !gasOk && 'peso de la bombona',
              ].filter(Boolean).join(', ')}.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
