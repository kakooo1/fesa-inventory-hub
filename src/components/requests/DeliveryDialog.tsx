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
import { downloadReceiptForRequest } from './receiptFromRequest';

interface DeliveryDialogProps {
  request: MaterialRequestWithItems | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** El bodeguero entrega los materiales: ambos firman y se genera el comprobante en PDF. */
export function DeliveryDialog({ request, open, onOpenChange }: DeliveryDialogProps) {
  const { userProfile } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const markPickedUp = useMarkAsPickedUp();

  const requesterName = (request as unknown as { profiles?: { name?: string } } | null)?.profiles?.name || '';
  const [receiverName, setReceiverName] = useState(requesterName);
  const [receiverSig, setReceiverSig] = useState<string | null>(null);
  const [delivererSig, setDelivererSig] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Reinicia las firmas cada vez que se abre para otra solicitud
  const [padKey, setPadKey] = useState(0);

  useEffect(() => {
    if (open) {
      setReceiverName(requesterName);
      setReceiverSig(null);
      setDelivererSig(null);
      setPadKey(k => k + 1);
    }
  }, [open, request?.id, requesterName]);

  if (!request) return null;

  const items = (request.material_request_items || []).filter(
    it => (it.quantity_approved ?? it.quantity_requested) > 0
  );
  const hasTools = items.some(it => (it.inventory_items?.category === 'tool' || !!it.inventory_items?.returnable));
  const returnDay = request.expected_return
    ? format(new Date(`${request.expected_return}T12:00:00`), "EEEE d 'de' MMMM", { locale: es })
    : null;

  const canConfirm = !!receiverName.trim() && !!receiverSig && !!delivererSig && !saving;

  const handleConfirm = async () => {
    if (!userProfile) return;
    setSaving(true);
    try {
      // 1) Registrar la entrega (crea los préstamos de herramientas una sola vez)
      await markPickedUp.mutateAsync({ requestId: request.id, pickedUpBy: userProfile.user_id });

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

      // 3) Descargar el comprobante
      await downloadReceiptForRequest({
        ...request,
        status: 'returned',
        picked_up_by: userProfile.user_id,
        picked_up_at: new Date().toISOString(),
        receiver_name: receiverName.trim(),
        receiver_signature: receiverSig,
        deliverer_signature: delivererSig,
      });

      queryClient.invalidateQueries({ queryKey: ['material-requests'] });
      toast({ title: 'Entrega registrada', description: 'Se descargó el comprobante en PDF.' });
      onOpenChange(false);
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
                      {it.quantity_approved ?? it.quantity_requested} {it.inventory_items?.unit}
                    </td>
                    <td className="px-3 py-2">
                      {(it.inventory_items?.category === 'tool' || !!it.inventory_items?.returnable) ? (
                        <Badge className="bg-amber-100 text-amber-800">Préstamo</Badge>
                      ) : (
                        <Badge variant="outline">Consumo</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {hasTools && (
            <p className="text-sm rounded-lg bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2">
              Las herramientas quedan prestadas
              {returnDay ? <> y deben devolverse a más tardar el <strong>{returnDay}</strong>.</> : <> por 7 días.</>}
            </p>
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
              Confirmar entrega y descargar comprobante
            </Button>
          </div>
          {!canConfirm && !saving && (
            <p className="text-xs text-muted-foreground text-right -mt-2">
              Para confirmar faltan: {[
                !receiverName.trim() && 'nombre',
                !receiverSig && 'firma de quien recibe',
                !delivererSig && 'firma de bodega',
              ].filter(Boolean).join(', ')}.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
