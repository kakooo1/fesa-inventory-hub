import { useEffect, useState } from 'react';
import { Loader2, PackageCheck, Undo2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useRequestLoans, type MaterialRequestWithItems } from '@/hooks/useDatabase';
import { surplusOf, useRequestReturns, useReturnSurplus } from '@/hooks/useSurplus';
import { requestNo } from '@/lib/requestNo';
import { fmtQty } from './ReturnLoanDialog';

interface SurplusDialogProps {
  request: MaterialRequestWithItems | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** true: bodega cuenta y recibe. false: el trabajador solo avisa. */
  receive: boolean;
}

const parse = (s: string) => (s.trim() === '' ? 0 : Number(s.replace(',', '.')));

/** Devolver lo que sobró de una solicitud entregada. */
export function SurplusDialog({ request, open, onOpenChange, receive }: SurplusDialogProps) {
  const id = open ? request?.id : null;
  const { data: returns = [], isLoading: l1 } = useRequestReturns(id);
  const { data: loans = [], isLoading: l2 } = useRequestLoans(id);
  const save = useReturnSurplus();
  const [edits, setEdits] = useState<Record<string, string>>({});

  useEffect(() => { if (open) setEdits({}); }, [open, request?.id]);

  if (!request) return null;
  const rows = (request.material_request_items || [])
    .filter(it => it.weight_out == null && !loans.some(l => l.item_id === it.material_id))
    .map(it => {
      const delivered = Number(it.quantity_approved ?? it.quantity_requested);
      const s = surplusOf(it.id, delivered, returns);
      const text = edits[it.id] ?? (s.pending ? String(s.pending).replace('.', ',') : '');
      const q = parse(text);
      return { it, delivered, ...s, text, q, bad: Number.isNaN(q) || q < 0 || q > s.max, unit: it.inventory_items?.unit || '' };
    })
    .filter(r => r.max > 0);

  // Se envían las filas con cantidad y las que tenían un aviso (para poder dejarlo en 0)
  const toSend = rows.filter(r => r.q > 0 || r.pending > 0);
  const canSave = !l1 && !l2 && toSend.length > 0 && !rows.some(r => r.bad) && !save.isPending;

  const submit = async () => {
    try {
      await save.mutateAsync({ requestId: request.id, receive, items: toSend.map(r => ({ id: r.it.id, quantity: r.q })) });
      onOpenChange(false);
    } catch { /* el aviso de error ya se mostró */ }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !save.isPending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-[560px] max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{receive ? 'Recibir sobrante' : 'Devolver sobrante'} · N° {requestNo(request)}</DialogTitle>
          <DialogDescription className="text-base">
            {receive
              ? 'Cuenta lo que te entregan y anota la cantidad. Al confirmar, vuelve al stock.'
              : 'Anota cuánto te sobró de cada cosa y llévalo a bodega.'}
          </DialogDescription>
        </DialogHeader>

        {l1 || l2 ? (
          <div className="h-28 rounded-xl bg-muted animate-pulse" />
        ) : rows.length === 0 ? (
          <p className="py-4 text-lg">En esta solicitud no queda nada por devolver aquí.</p>
        ) : (
          <div className="space-y-3">
            {rows.map(r => (
              <div key={r.it.id} className="rounded-lg border p-3">
                <p className="font-semibold break-words">{r.it.inventory_items?.name || 'Material'}</p>
                <p className="text-sm text-muted-foreground">
                  Se entregó: {fmtQty(r.delivered)} {r.unit}
                  {r.back > 0 && ` · Ya devuelto: ${fmtQty(r.back)}`}
                  {receive && r.pending > 0 && ` · Avisó: ${fmtQty(r.pending)}`}
                </p>
                <div className="mt-2 flex items-center gap-3">
                  <label htmlFor={`s-${r.it.id}`} className="font-medium">{receive ? 'Recibo' : 'Devuelvo'}</label>
                  <Input
                    id={`s-${r.it.id}`}
                    inputMode="decimal"
                    className="w-28 text-lg text-center"
                    placeholder="0"
                    value={r.text}
                    aria-invalid={r.bad}
                    onChange={e => setEdits(p => ({ ...p, [r.it.id]: e.target.value }))}
                  />
                  {!r.bad && r.q > 0 && <span className="text-base">Usado: <strong>{fmtQty(r.max - r.q)}</strong></span>}
                </div>
                {r.bad && <p className="mt-1 text-sm font-medium text-red-700" role="alert">Escribe un número entre 0 y {fmtQty(r.max)}.</p>}
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancelar</Button>
          {rows.length > 0 && (
            <Button onClick={submit} disabled={!canSave} className="gap-2">
              {save.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : receive ? <PackageCheck className="h-5 w-5" /> : <Undo2 className="h-5 w-5" />}
              {receive ? 'Confirmar y subir al stock' : 'Avisar a bodega'}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
