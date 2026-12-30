import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type { MaterialRequestWithItems } from '@/hooks/useDatabase';
import { requestNo } from '@/lib/requestNo';
import { requesterName } from './RequestCard';

export type RequestAction = 'approve' | 'reject' | 'ready';

const TEXT: Record<RequestAction, { title: (n: string) => string; body: string; yes: string; no: string; cls: string; comment?: string }> = {
  approve: { title: n => `¿Aprobar lo que pidió ${n}?`, body: 'Se descuenta del stock y bodega recibe el aviso para prepararlo.', yes: 'Sí, aprobar', no: 'Volver', cls: 'bg-green-700 hover:bg-green-800 text-white', comment: 'Ej: Aprobado, pero trata de que alcance' },
  reject: { title: n => `¿Rechazar lo que pidió ${n}?`, body: 'No se descuenta nada. Se le avisa que no fue aprobada.', yes: 'Sí, rechazar', no: 'Volver', cls: 'bg-red-700 hover:bg-red-800 text-white', comment: 'Cuéntale por qué. Ej: Usa primero lo que tienes' },
  ready: { title: n => `¿Ya juntaste todo lo de ${n}?`, body: 'Se le avisa que pase a bodega a retirarlo.', yes: 'Sí, está todo listo', no: 'Todavía no', cls: 'bg-green-700 hover:bg-green-800 text-white' },
};

interface ActionDialogProps {
  request: MaterialRequestWithItems | null;
  action: RequestAction;
  busy: boolean;
  onClose: () => void;
  onConfirm: (comment?: string) => void;
}

/** Pregunta corta antes de aprobar, rechazar o marcar como listo, para no equivocarse con un toque. */
export function ActionDialog({ request, action, busy, onClose, onConfirm }: ActionDialogProps) {
  const [comment, setComment] = useState('');
  useEffect(() => { setComment(''); }, [request?.id, action]);
  if (!request) return null;
  const t = TEXT[action];
  const short = action === 'approve' && (request.material_request_items || []).some(it => it.inventory_items && Number(it.inventory_items.available_quantity) < Number(it.quantity_requested));

  return (
    <Dialog open onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-[480px] max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-2xl leading-tight">{t.title(requesterName(request))}</DialogTitle>
          <DialogDescription className="text-base">Solicitud N° {requestNo(request)}. {t.body}</DialogDescription>
        </DialogHeader>
        {short && (
          <p className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-base text-red-900" role="alert">
            <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" /> En bodega queda menos de lo que pidió. Conviene cambiar la cantidad en “Ver detalle” antes de aprobar.
          </p>
        )}
        {t.comment && (
          <div className="space-y-1">
            <label htmlFor="act-comment" className="text-base font-medium">Mensaje para {requesterName(request)} (opcional)</label>
            <Textarea id="act-comment" value={comment} maxLength={500} rows={3} className="text-base" placeholder={t.comment} onChange={e => setComment(e.target.value)} />
          </div>
        )}
        <div className="flex flex-col gap-2">
          <Button className={cn('h-14 text-lg gap-2', t.cls)} disabled={busy} onClick={() => onConfirm(comment.trim() || undefined)}>
            {busy && <Loader2 className="h-5 w-5 animate-spin" />} {t.yes}
          </Button>
          <Button variant="outline" className="h-12 text-base" disabled={busy} onClick={onClose}>{t.no}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
