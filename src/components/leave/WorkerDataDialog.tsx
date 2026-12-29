import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { NumberInput } from '@/components/ui/number-input';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useUpdateWorkerData } from '@/hooks/useLeave';
import { currentAdjustment, formatRut, isValidRut, type WorkerData } from './leaveUtils';

/** Admin: RUT, fecha de ingreso, días por año y ajuste del saldo de un trabajador. */
export function WorkerDataDialog({ worker, open, onOpenChange }: { worker: WorkerData | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const save = useUpdateWorkerData();
  const [rut, setRut] = useState('');
  const [hire, setHire] = useState('');
  const [perYear, setPerYear] = useState(15);
  const [adj, setAdj] = useState(0);

  useEffect(() => {
    if (open && worker) {
      setRut(worker.rut || '');
      setHire(worker.hire_date || '');
      setPerYear(Number(worker.vacation_days_per_year ?? 15));
      setAdj(currentAdjustment(worker)); // los ajustes de años anteriores ya no cuentan
    }
  }, [open, worker]);

  if (!worker) return null;
  const rutOk = !rut || isValidRut(rut);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rutOk) return;
    await save.mutateAsync({
      userId: worker.user_id,
      rut: rut ? formatRut(rut) : null,
      hireDate: hire || null,
      perYear: Number.isFinite(perYear) ? perYear : 15,
      adjustment: adj || 0,
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !save.isPending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>Datos laborales de {worker.name}</DialogTitle>
          <DialogDescription>Con esto se calcula su saldo de vacaciones.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <Label htmlFor="wd-rut">RUT</Label>
            <Input id="wd-rut" value={rut} onChange={(e) => setRut(e.target.value)} placeholder="12.345.678-9" className="h-11" />
            {!rutOk && <p className="text-xs text-red-600 mt-1">RUT no válido</p>}
          </div>
          <div>
            <Label htmlFor="wd-hire">Fecha de ingreso a la empresa</Label>
            <Input id="wd-hire" type="date" value={hire} onChange={(e) => setHire(e.target.value)} className="h-11" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="wd-year">Días de vacaciones por año</Label>
              <NumberInput id="wd-year" decimal value={perYear} onChange={setPerYear} className="h-11" />
            </div>
            <div>
              <Label htmlFor="wd-adj">Ajuste de este año (días)</Label>
              <NumberInput id="wd-adj" decimal negative value={adj} onChange={setAdj} className="h-11" />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Cada año, en el aniversario de ingreso, la cuenta vuelve a estos días y no se acumula lo anterior. Usa el <strong>ajuste</strong> para
            descontar vacaciones de este año que no están en el sistema (número negativo, ej. -4) o dar días extra (positivo). Vale solo hasta el próximo aniversario.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancelar</Button>
            <Button type="submit" className="h-11 gap-2" disabled={save.isPending || !rutOk}>
              {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Guardar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
