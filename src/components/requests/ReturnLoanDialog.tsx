import { useEffect, useState } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useReturnLoan, type Loan } from '@/hooks/useDatabase';

export const fmtQty = (n: number | string | null | undefined) =>
  Number(n ?? 0).toLocaleString('es-CL', { maximumFractionDigits: 3 });

/**
 * Registrar una devolución. Se puede devolver todo o solo lo que sobró;
 * lo que no vuelve se da por usado (ya estaba descontado del stock).
 */
export function ReturnLoanDialog({
  loan,
  open,
  onOpenChange,
}: {
  loan: (Loan & { item?: { name?: string; unit?: string } }) | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const returnLoan = useReturnLoan();
  const [qty, setQty] = useState('');

  useEffect(() => {
    if (open && loan) setQty(String(loan.quantity));
  }, [open, loan]);

  if (!loan) return null;
  const total = Number(loan.quantity);
  const value = Number(qty.replace(',', '.'));
  const valid = qty !== '' && !isNaN(value) && value >= 0 && value <= total;
  const used = valid ? Math.round((total - value) * 1000) / 1000 : 0;
  const unit = loan.item?.unit || 'unidad';

  const save = async () => {
    if (!valid) return;
    await returnLoan.mutateAsync({ id: loan.id, item_id: loan.item_id, quantity: total, returned: value });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !returnLoan.isPending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>Registrar devolución</DialogTitle>
          <DialogDescription>
            {loan.item?.name || 'Artículo'} — se llevó {fmtQty(total)} {unit}
            {loan.borrower_name ? ` (${loan.borrower_name})` : ''}.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label htmlFor="ret-qty">¿Cuánto devuelve?</Label>
            <div className="flex gap-2 mt-1">
              <Input
                id="ret-qty"
                type="number"
                inputMode="decimal"
                min={0}
                max={total}
                step="any"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="h-12 text-lg"
              />
              <Button type="button" variant="outline" className="h-12" onClick={() => setQty(String(total))}>Todo</Button>
              <Button type="button" variant="outline" className="h-12" onClick={() => setQty('0')}>Nada</Button>
            </div>
            {!valid && qty !== '' && <p className="text-xs text-red-600 mt-1">Debe ser entre 0 y {fmtQty(total)}.</p>}
          </div>

          {valid && used > 0 && (
            <p className="text-sm rounded-lg bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2">
              {fmtQty(used)} {unit} quedan como <strong>usados</strong> (no vuelven al stock).
            </p>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button variant="outline" className="h-11" onClick={() => onOpenChange(false)} disabled={returnLoan.isPending}>Cancelar</Button>
            <Button className="h-11 gap-2" onClick={save} disabled={!valid || returnLoan.isPending}>
              {returnLoan.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
              Guardar devolución
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
