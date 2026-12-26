import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, PencilRuler } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { useRequestLoans, type MaterialRequestWithItems } from '@/hooks/useDatabase';
import { surplusOf, useRequestReturns } from '@/hooks/useSurplus';
import { cylinderOut, isRefrigerant, parseKg } from '@/lib/refrigerant';
import { requestNo } from '@/lib/requestNo';
import { fmtQty } from './ReturnLoanDialog';

export interface QuantityCorrection {
  id: string;
  request_item_id: string;
  old_used: number;
  new_used: number;
  reason: string | null;
  corrected_by_name: string | null;
  created_at: string;
}

export function useRequestCorrections(requestId?: string | null) {
  return useQuery({
    queryKey: ['quantity-corrections', requestId],
    enabled: !!requestId,
    queryFn: async () => {
      const { data, error } = await supabase.from('quantity_corrections' as never).select('*').eq('request_id', requestId as never).order('created_at');
      if (error) throw error;
      return (data || []) as unknown as QuantityCorrection[];
    },
  });
}

interface CorrectDialogProps {
  request: MaterialRequestWithItems | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void;
}

/** Bodega o administración corrigen cuánto se ocupó de verdad. El stock se ajusta solo. */
export function CorrectDialog({ request, open, onOpenChange, onSaved }: CorrectDialogProps) {
  const qc = useQueryClient();
  const id = open ? request?.id : null;
  const { data: loans = [], isLoading: l1 } = useRequestLoans(id);
  const { data: returns = [], isLoading: l2 } = useRequestReturns(id);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  useEffect(() => { if (open) { setEdits({}); setReason(''); } }, [open, request?.id]);

  const save = useMutation({
    mutationFn: async (items: { id: string; quantity: number }[]) => {
      const { error } = await supabase.rpc('correct_request_quantities' as never, { p_request_id: request!.id, p_items: items, p_reason: reason.trim() || null } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      ['material-requests', 'inventory-items', 'stock-history', 'notifications', 'loans', 'quantity-corrections'].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
      toast.success('Cantidad corregida. El stock ya se ajustó.');
      onOpenChange(false);
      onSaved?.();
    },
    onError: (e) => { toast.error('No se pudo corregir: ' + ((e as { message?: string }).message || 'error')); },
  });

  if (!request) return null;
  const delivered = request.status === 'returned';
  const rows = (request.material_request_items || []).map(it => {
    const qty = Number(it.quantity_approved ?? it.quantity_requested);
    const loan = loans.find(l => l.item_id === it.material_id);
    const unit = isRefrigerant(it.inventory_items?.name) ? 'kg' : it.inventory_items?.unit || '';
    let current = qty;
    let max: number | null = null;
    let locked: string | null = null;
    if (loan) {
      if (!loan.returned_at) locked = 'Está prestado. Se corrige al marcarlo devuelto.';
      max = Number(loan.quantity);
      current = Number(loan.quantity) - Number(loan.returned_quantity ?? loan.quantity);
    } else if (it.weight_out != null) {
      if (cylinderOut(it)) locked = 'Primero pesa la bombona de vuelta.';
      max = Number(it.weight_out);
      current = Number(it.used_kg ?? 0);
    } else if (delivered) {
      current = surplusOf(it.id, qty, returns).max;
    }
    const text = edits[it.id] ?? '';
    const v = parseKg(text);
    const bad = text.trim() !== '' && (Number.isNaN(v) || v < 0 || (max != null && v > max));
    return { it, unit, current, max, locked, text, v, bad, changed: text.trim() !== '' && !bad && v !== current };
  });
  const changed = rows.filter(r => r.changed && !r.locked);

  return (
    <Dialog open={open} onOpenChange={(o) => !save.isPending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-[560px] max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Corregir cantidades · N° {requestNo(request)}</DialogTitle>
          <DialogDescription className="text-base">
            {delivered ? 'Anota cuánto se ocupó de verdad.' : 'Anota cuánto se va a entregar.'} Cambia solo lo que está mal: el stock se ajusta solo.
          </DialogDescription>
        </DialogHeader>
        {l1 || l2 ? (
          <div className="h-28 rounded-xl bg-muted animate-pulse" />
        ) : (
          <div className="space-y-3">
            {rows.map(r => (
              <div key={r.it.id} className="rounded-lg border p-3 space-y-2">
                <p className="font-semibold break-words">{r.it.inventory_items?.name || 'Material'}</p>
                {r.locked ? (
                  <p className="text-muted-foreground">{r.locked}</p>
                ) : (
                  <>
                    <p>Ahora dice: <strong>{fmtQty(r.current)} {r.unit}</strong></p>
                    <div className="flex items-center gap-3">
                      <label htmlFor={`c-${r.it.id}`} className="font-medium">Cantidad real</label>
                      <Input id={`c-${r.it.id}`} inputMode="decimal" className="w-32 text-lg text-center" placeholder={fmtQty(r.current)} value={r.text}
                        aria-invalid={r.bad} onChange={e => setEdits(p => ({ ...p, [r.it.id]: e.target.value }))} />
                      <span className="text-muted-foreground">{r.unit}</span>
                    </div>
                    {r.bad && <p className="text-sm font-medium text-red-700" role="alert">{r.max != null ? `Escribe un número entre 0 y ${fmtQty(r.max)}.` : 'Escribe un número de 0 o más.'}</p>}
                    {r.changed && (
                      <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-amber-950">
                        Cambia de {fmtQty(r.current)} a <strong>{fmtQty(r.v)}</strong>: {r.v > r.current
                          ? `se descuentan ${fmtQty(r.v - r.current)} más del stock.`
                          : `vuelven ${fmtQty(r.current - r.v)} al stock.`}
                      </p>
                    )}
                  </>
                )}
              </div>
            ))}
            <div>
              <label htmlFor="c-reason" className="block font-medium mb-1.5">¿Por qué se corrige? (opcional)</label>
              <Input id="c-reason" maxLength={200} value={reason} onChange={e => setReason(e.target.value)} placeholder="Ej: se anotó una bombona como 1 kilo" />
            </div>
          </div>
        )}
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancelar</Button>
          <Button className="gap-2" disabled={!changed.length || rows.some(r => r.bad) || save.isPending}
            onClick={() => save.mutate(changed.map(r => ({ id: r.it.id, quantity: r.v })))}>
            {save.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <PencilRuler className="h-5 w-5" />} Guardar corrección
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
