import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, FileDown, Loader2, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { useCancelLeave, useDecideLeave } from '@/hooks/useLeave';
import { SignaturePad } from '@/components/requests/SignaturePad';
import { downloadLeavePdf } from './leavePdf';
import { toast } from 'sonner';
import {
  computeBalance, fmtYmd, leaveStart, ymdToDate, describeLeave, DISCOUNT_LABELS, fmtDays, folioText, seniorityText, STATUS_INFO,
  type LeaveRequest, type WorkerData,
} from './leaveUtils';

interface Props {
  request: LeaveRequest | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  worker?: WorkerData;
  allRequests: LeaveRequest[];
}

/** Detalle de una solicitud. El admin ve el saldo del trabajador y aprueba o rechaza con su firma. */
export function LeaveReviewDialog({ request, open, onOpenChange, worker, allRequests }: Props) {
  const { userProfile } = useAuth();
  const decide = useDecideLeave();
  const cancel = useCancelLeave();
  const [comment, setComment] = useState('');
  const [signature, setSignature] = useState<string | null>(null);
  const [padKey, setPadKey] = useState(0);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (open) { setComment(''); setSignature(null); setPadKey(k => k + 1); }
  }, [open, request?.id]);

  const balance = useMemo(() => computeBalance(worker, allRequests, request ? ymdToDate(leaveStart(request)) : undefined), [worker, allRequests, request]);

  if (!request) return null;

  const isAdmin = (userProfile?.role === 'admin' || userProfile?.role === 'secretaria');
  const isOwner = request.requester_id === userProfile?.user_id;
  // La secretaria no aprueba su propia solicitud: la aprueba el administrador
  const canDecide = isAdmin && (userProfile?.role === 'admin' || !isOwner);
  const pending = request.status === 'pending';
  const st = STATUS_INFO[request.status];
  const days = Number(request.days);
  // Si está pendiente, su propio descuento está incluido en "por aprobar"; el saldo tras aprobar descuenta solo este
  const afterApprove = Math.round((balance.available - days) * 100) / 100;
  const needsYear = days > 0 && !balance.oneYear;

  const busy = decide.isPending || cancel.isPending;

  const doDecide = async (approve: boolean) => {
    if (!userProfile) return;
    await decide.mutateAsync({
      request,
      approve,
      adminId: userProfile.user_id,
      adminName: userProfile.name,
      signature,
      comment,
    });
    onOpenChange(false);
  };

  const row = (label: string, value: React.ReactNode) => (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-sm font-medium">{value}</p>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-[620px] max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2 text-xl">
            {request.kind === 'vacaciones' ? 'Vacaciones' : 'Permiso'} N° {folioText(request.folio)}
            <Badge className={st.cls}>{st.label}</Badge>
          </DialogTitle>
          <DialogDescription>{describeLeave(request)}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4 rounded-xl border p-4">
            {row('Trabajador', request.requester_name)}
            {row('RUT', request.requester_rut || '-')}
            {row('Solicitado el', new Date(request.created_at).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' }))}
            {request.kind === 'permiso'
              ? row('Descuento', request.discount ? DISCOUNT_LABELS[request.discount] : 'No indicado')
              : row('Días hábiles', fmtDays(days))}
            {request.reason && <div className="col-span-2">{row(request.kind === 'permiso' ? 'Motivo' : 'Comentario', request.reason)}</div>}
            {request.decided_at && (
              <div className="col-span-2">
                {row(
                  request.status === 'approved' ? 'Aprobado por' : 'Rechazado por',
                  `${request.decided_by_name || '-'} el ${new Date(request.decided_at).toLocaleDateString('es-CL')}${request.admin_comment ? ` — "${request.admin_comment}"` : ''}`
                )}
              </div>
            )}
          </div>

          {/* Saldo del trabajador (lo que pidió el jefe: verlo al momento de la solicitud) */}
          {(isAdmin || isOwner) && (
            <div className={cn('rounded-xl border-2 p-4', days > 0 && afterApprove < 0 ? 'border-red-300 bg-red-50' : 'border-blue-200 bg-blue-50/50')}>
              <p className="font-semibold mb-2">Vacaciones de {request.requester_name.split(' ')[0]}</p>
              {balance.hasHireDate ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                  <div><p className="text-2xl font-bold">{String(balance.earned).replace('.', ',')}</p><p className="text-xs text-muted-foreground">del año</p></div>
                  <div><p className="text-2xl font-bold">{String(balance.used).replace('.', ',')}</p><p className="text-xs text-muted-foreground">usados</p></div>
                  <div><p className="text-2xl font-bold">{String(balance.available).replace('.', ',')}</p><p className="text-xs text-muted-foreground">disponibles</p></div>
                  <div>
                    <p className={cn('text-2xl font-bold', days > 0 && afterApprove < 0 && 'text-red-700')}>
                      {days > 0 && pending ? String(afterApprove).replace('.', ',') : '—'}
                    </p>
                    <p className="text-xs text-muted-foreground">{days > 0 && pending ? 'si se aprueba' : 'no descuenta'}</p>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Sin fecha de ingreso registrada. Complétala en la pestaña “Saldos” para calcular sus días.</p>
              )}
              <p className="text-xs text-muted-foreground mt-2">Antigüedad: {seniorityText(worker?.hire_date)}{balance.renewsOn && ` · La cuenta se renueva el ${fmtYmd(balance.renewsOn)}`}</p>
              {needsYear && balance.hasHireDate && (
                <p className="mt-2 text-sm text-amber-800 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4" /> Aún no cumple 1 año de antigüedad (requisito para vacaciones).
                </p>
              )}
            </div>
          )}

          {isAdmin && pending && !canDecide && (
            <p className="text-sm rounded-lg bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2">Tu solicitud la revisa y aprueba el administrador.</p>
          )}

          {canDecide && pending && (
            <div className="space-y-3">
              <div>
                <Label htmlFor="lv-comment">Comentario para el trabajador (opcional)</Label>
                <Textarea id="lv-comment" value={comment} onChange={(e) => setComment(e.target.value)} rows={2} />
              </div>
              <SignaturePad key={padKey} label="Firma gerencia general (necesaria para aprobar)" onChange={setSignature} />
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button
              variant="outline"
              className="h-11 gap-2 mr-auto"
              disabled={downloading}
              onClick={async () => { setDownloading(true); try { await downloadLeavePdf(request); } catch (e) { toast.error('No se pudo generar el PDF: ' + (e instanceof Error ? e.message : String(e))); } finally { setDownloading(false); } }}
            >
              {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
              Ver e imprimir
            </Button>

            {isOwner && pending && !canDecide && (
              <Button variant="outline" className="h-11" disabled={busy} onClick={async () => { await cancel.mutateAsync(request.id); onOpenChange(false); }}>
                Anular mi solicitud
              </Button>
            )}

            {canDecide && pending && (
              <>
                <Button variant="outline" className="h-11 gap-2 text-red-700 border-red-200 hover:bg-red-50" disabled={busy} onClick={() => doDecide(false)}>
                  <X className="h-4 w-4" /> Rechazar
                </Button>
                <Button className="h-11 gap-2 bg-green-600 hover:bg-green-700" disabled={busy || !signature} onClick={() => doDecide(true)}>
                  {decide.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  Aprobar
                </Button>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
