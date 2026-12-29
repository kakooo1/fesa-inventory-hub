import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Clock, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { NumberInput } from '@/components/ui/number-input';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { useCreateLeave } from '@/hooks/useLeave';
import { SignaturePad } from '@/components/requests/SignaturePad';
import {
  businessDays, computeBalance, fmtDays, formatRut, isValidRut, permitDaysFromHours, todayYmd, ymdToDate, fmtYmd,
  type Balance, type LeaveDiscount, type LeaveKind, type LeaveRequest, type WorkerData,
} from './leaveUtils';

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  worker?: WorkerData;
  myRequests: LeaveRequest[];
}

const DISCOUNTS: { value: LeaveDiscount | 'none'; label: string }[] = [
  { value: 'remuneraciones', label: 'Descontar de mi sueldo (remuneraciones)' },
  { value: 'horas_extras', label: 'Descontar de mis horas extras' },
  { value: 'vacaciones', label: 'Descontar de mis vacaciones' },
  { value: 'none', label: 'Sin descuento / lo decide el administrador' },
];

export function LeaveRequestDialog({ open, onOpenChange, worker, myRequests }: Props) {
  const { userProfile } = useAuth();
  const create = useCreateLeave();

  const [kind, setKind] = useState<LeaveKind>('permiso');
  const [rut, setRut] = useState('');
  const [permitDate, setPermitDate] = useState(todayYmd());
  const [fullDay, setFullDay] = useState(true);
  const [hourFrom, setHourFrom] = useState('09:00');
  const [hourTo, setHourTo] = useState('13:00');
  const [reason, setReason] = useState('');
  const [discount, setDiscount] = useState<LeaveDiscount | 'none'>('none');
  const [vacFrom, setVacFrom] = useState('');
  const [vacTo, setVacTo] = useState('');
  const [vacDays, setVacDays] = useState(0);
  const [signature, setSignature] = useState<string | null>(null);
  const [padKey, setPadKey] = useState(0);

  useEffect(() => {
    if (!open) return;
    setKind('permiso');
    setRut(worker?.rut || '');
    setPermitDate(todayYmd());
    setFullDay(true);
    setHourFrom('09:00');
    setHourTo('13:00');
    setReason('');
    setDiscount('none');
    setVacFrom('');
    setVacTo('');
    setVacDays(0);
    setSignature(null);
    setPadKey(k => k + 1);
  }, [open, worker?.rut]);

  // Días hábiles automáticos al elegir el rango
  useEffect(() => {
    if (vacFrom && vacTo) setVacDays(businessDays(vacFrom, vacTo));
  }, [vacFrom, vacTo]);

  const balance: Balance = useMemo(() => {
    // El saldo es el del año laboral en que cae lo que se pide
    const day = kind === 'vacaciones' ? vacFrom : permitDate;
    return computeBalance(worker, myRequests, day ? ymdToDate(day) : undefined);
  }, [worker, myRequests, kind, vacFrom, permitDate]);

  const days =
    kind === 'vacaciones' ? (vacDays || 0)
    : discount === 'vacaciones' ? (fullDay ? 1 : permitDaysFromHours(hourFrom, hourTo))
    : 0;

  const problems: string[] = [];
  if (!isValidRut(rut)) problems.push('RUT válido');
  if (kind === 'permiso') {
    if (!permitDate) problems.push('fecha del permiso');
    if (!reason.trim()) problems.push('motivo');
    if (!fullDay && hourTo <= hourFrom) problems.push('horas (la hora "hasta" debe ser mayor)');
  } else {
    if (!vacFrom || !vacTo) problems.push('fechas de vacaciones');
    else if (vacTo < vacFrom) problems.push('fechas (el "al" debe ser después del "del")');
    if (!(vacDays > 0)) problems.push('cantidad de días');
  }
  if (!signature) problems.push('tu firma');

  const usesVacation = days > 0;
  const after = Math.round((balance.available - balance.pending - days) * 100) / 100;

  const submit = async () => {
    if (problems.length || !userProfile) return;
    await create.mutateAsync({
      requesterId: userProfile.user_id,
      requesterName: userProfile.name,
      rut: formatRut(rut),
      kind,
      permitDate,
      reason: reason.trim(),
      hourFrom: kind === 'permiso' && !fullDay ? hourFrom : undefined,
      hourTo: kind === 'permiso' && !fullDay ? hourTo : undefined,
      discount: discount === 'none' ? null : discount,
      vacationFrom: vacFrom,
      vacationTo: vacTo,
      days,
      workerSignature: signature as string,
    });
    onOpenChange(false);
  };

  const KindButton = ({ value, icon: Icon, title, hint }: { value: LeaveKind; icon: typeof Clock; title: string; hint: string }) => (
    <button
      type="button"
      onClick={() => setKind(value)}
      className={cn(
        'flex-1 rounded-xl border-2 p-4 text-left transition-colors',
        kind === value ? 'border-primary bg-primary/5' : 'border-input hover:bg-muted/50'
      )}
    >
      <Icon className={cn('h-6 w-6 mb-1', kind === value ? 'text-primary' : 'text-muted-foreground')} />
      <p className="font-semibold">{title}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </button>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !create.isPending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-[620px] max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-xl">Solicitar permiso o vacaciones</DialogTitle>
          <DialogDescription>Completa los datos y firma. El administrador recibirá un aviso.</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="flex gap-3">
            <KindButton value="permiso" icon={Clock} title="Permiso" hint="Unas horas o un día" />
            <KindButton value="vacaciones" icon={CalendarDays} title="Vacaciones" hint="Días a cuenta de tus vacaciones" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Nombre</Label>
              <Input value={userProfile?.name || ''} disabled className="h-11 bg-muted" />
            </div>
            <div>
              <Label htmlFor="lv-rut">RUT</Label>
              <Input
                id="lv-rut"
                value={rut}
                onChange={(e) => setRut(e.target.value)}
                onBlur={() => isValidRut(rut) && setRut(formatRut(rut))}
                placeholder="12.345.678-9"
                className={cn('h-11', rut && !isValidRut(rut) && 'border-red-400')}
              />
              {rut && !isValidRut(rut) && <p className="text-xs text-red-600 mt-1">RUT no válido</p>}
            </div>
          </div>

          {kind === 'permiso' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="lv-date">Fecha del permiso</Label>
                  <Input id="lv-date" type="date" value={permitDate} onChange={(e) => setPermitDate(e.target.value)} className="h-11" />
                </div>
                <div>
                  <Label>Duración</Label>
                  <div className="flex gap-2">
                    <Button type="button" variant={fullDay ? 'default' : 'outline'} className="h-11 flex-1" onClick={() => setFullDay(true)}>Día completo</Button>
                    <Button type="button" variant={!fullDay ? 'default' : 'outline'} className="h-11 flex-1" onClick={() => setFullDay(false)}>Por horas</Button>
                  </div>
                </div>
              </div>
              {!fullDay && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="lv-from">Desde</Label>
                    <Input id="lv-from" type="time" value={hourFrom} onChange={(e) => setHourFrom(e.target.value)} className="h-11" />
                  </div>
                  <div>
                    <Label htmlFor="lv-to">Hasta</Label>
                    <Input id="lv-to" type="time" value={hourTo} onChange={(e) => setHourTo(e.target.value)} className="h-11" />
                  </div>
                </div>
              )}
              <div>
                <Label htmlFor="lv-reason">Motivo</Label>
                <Textarea id="lv-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Ej: hora médica, trámite, asunto familiar…" />
              </div>
              <div>
                <Label>Descuento</Label>
                <div className="grid gap-2 mt-1">
                  {DISCOUNTS.map(d => (
                    <label key={d.value} className={cn('flex items-center gap-3 rounded-lg border p-3 cursor-pointer', discount === d.value && 'border-primary bg-primary/5')}>
                      <input type="radio" name="lv-discount" checked={discount === d.value} onChange={() => setDiscount(d.value)} className="h-4 w-4" />
                      <span className="text-sm">{d.label}</span>
                    </label>
                  ))}
                </div>
                {discount === 'vacaciones' && !balance.oneYear && (
                  <p className="text-xs text-amber-700 mt-1">Ojo: descontar de vacaciones es solo para quienes tienen al menos 1 año de antigüedad.</p>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="lv-vfrom">Del</Label>
                  <Input id="lv-vfrom" type="date" value={vacFrom} min={todayYmd()} onChange={(e) => setVacFrom(e.target.value)} className="h-11" />
                </div>
                <div>
                  <Label htmlFor="lv-vto">Al</Label>
                  <Input id="lv-vto" type="date" value={vacTo} min={vacFrom || todayYmd()} onChange={(e) => setVacTo(e.target.value)} className="h-11" />
                </div>
              </div>
              <div className="max-w-[220px]">
                <Label htmlFor="lv-days">Días hábiles</Label>
                <NumberInput id="lv-days" decimal value={vacDays} onChange={setVacDays} className="h-11 text-base" />
                <p className="text-xs text-muted-foreground mt-1">Se calcula de lunes a viernes. Si hay feriados, corrígelo.</p>
              </div>
              {!balance.oneYear && balance.hasHireDate && (
                <p className="text-sm rounded-lg bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2">
                  Las vacaciones requieren al menos 1 año de antigüedad. Puedes enviarla igual; el administrador decide.
                </p>
              )}
              <div>
                <Label htmlFor="lv-vreason">Comentario (opcional)</Label>
                <Textarea id="lv-vreason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
              </div>
            </div>
          )}

          {/* Saldo */}
          <div className={cn('rounded-xl border p-4', usesVacation && after < 0 ? 'border-red-300 bg-red-50' : 'bg-muted/40')}>
            <p className="text-sm font-semibold mb-1">Tus vacaciones</p>
            {balance.hasHireDate ? (
              <p className="text-sm">
                Disponibles: <strong>{fmtDays(balance.available)}</strong>
                {balance.pending > 0 && <> · Por aprobar: {fmtDays(balance.pending)}</>}
                {usesVacation && <> · Con esta solicitud quedarían <strong className={after < 0 ? 'text-red-700' : ''}>{fmtDays(after)}</strong></>}
                {balance.renewsOn && <span className="block mt-1 text-muted-foreground">Tu cuenta se renueva el {fmtYmd(balance.renewsOn)}. Los días que no uses no se acumulan.</span>}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">Aún no está registrada tu fecha de ingreso. El administrador la completará para calcular tu saldo.</p>
            )}
          </div>

          <SignaturePad key={padKey} label="Tu firma (firma trabajador)" onChange={setSignature} />

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={() => onOpenChange(false)} disabled={create.isPending}>Cancelar</Button>
            <Button type="button" className="h-11 gap-2" disabled={problems.length > 0 || create.isPending} onClick={submit}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Enviar solicitud
            </Button>
          </div>
          {problems.length > 0 && (
            <p className="text-xs text-muted-foreground text-right -mt-2">Falta: {problems.join(', ')}.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
