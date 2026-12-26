import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Scale } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { supabase } from '@/integrations/supabase/client';
import type { MaterialRequestWithItems } from '@/hooks/useDatabase';
import { cylinderOut } from '@/lib/refrigerant';
import { requestNo } from '@/lib/requestNo';
import { KiloInput } from './KiloInput';
import { fmtQty } from './ReturnLoanDialog';

interface WeighDialogProps {
  request: MaterialRequestWithItems | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void;
}

/** Bodega pesa la bombona cuando vuelve: lo usado es la diferencia. */
export function WeighDialog({ request, open, onOpenChange, onSaved }: WeighDialogProps) {
  const qc = useQueryClient();
  const [kg, setKg] = useState<Record<string, number>>({});
  const [lost, setLost] = useState<Record<string, boolean>>({});
  const [formKey, setFormKey] = useState(0);
  useEffect(() => { if (open) { setKg({}); setLost({}); setFormKey(k => k + 1); } }, [open, request?.id]);

  const save = useMutation({
    mutationFn: async (rows: { id: string; lost: boolean; kg: number }[]) => {
      for (const r of rows) {
        const { error } = await supabase.rpc('weigh_refrigerant' as never, (r.lost ? { p_item_id: r.id, p_used: r.kg } : { p_item_id: r.id, p_weight_in: r.kg }) as never);
        if (error) throw error;
      }
    },
    onSuccess: () => { toast.success('Bombona pesada. El stock ya se actualizó.'); onOpenChange(false); onSaved?.(); },
    onError: (e) => { toast.error('No se pudo guardar: ' + ((e as { message?: string }).message || 'error')); },
    onSettled: () => { ['material-requests', 'inventory-items', 'stock-history', 'notifications'].forEach(k => qc.invalidateQueries({ queryKey: [k] })); },
  });

  if (!request) return null;
  const rows = (request.material_request_items || []).filter(cylinderOut).map(it => {
    const out = Number(it.weight_out);
    const v = kg[it.id];
    const filled = v !== undefined && Number.isFinite(v);
    const bad = v !== undefined && !Number.isNaN(v) && (v < 0 || v > out);
    const used = filled && !bad ? Math.round((lost[it.id] ? v : out - v) * 1000) / 1000 : null;
    return { it, out, v, bad, used };
  });
  // Se puede pesar una y dejar las demás para después
  const ready = rows.filter(r => r.used != null);

  return (
    <Dialog open={open} onOpenChange={(o) => !save.isPending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-[560px] max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Pesar bombona · N° {requestNo(request)}</DialogTitle>
          <DialogDescription className="text-base">Pesa la bombona que te devuelven y anota el peso. Los kilos usados se calculan solos.</DialogDescription>
        </DialogHeader>
        {rows.length === 0 && <p className="py-4 text-lg">No quedan bombonas por pesar en esta solicitud.</p>}
        <div className="space-y-3">
          {rows.map(({ it, out, bad, used }) => (
            <div key={it.id} className="rounded-lg border p-3 space-y-2">
              <p className="font-semibold break-words">{it.inventory_items?.name}</p>
              <p>Salió con <strong>{fmtQty(out)} kg</strong> · pidió {fmtQty(it.quantity_approved ?? it.quantity_requested)} kg</p>
              <div className="flex items-center gap-3">
                <label htmlFor={`w-${it.id}`} className="font-medium">{lost[it.id] ? 'Kilos usados' : 'Peso al volver'}</label>
                <div className="w-36"><KiloInput key={`${formKey}-${!!lost[it.id]}`} id={`w-${it.id}`} value={0} onChange={v => setKg(p => ({ ...p, [it.id]: v }))} /></div>
              </div>
              {bad && <p className="text-sm font-medium text-red-700" role="alert">No puede ser más que {fmtQty(out)} kg, el peso con que salió.</p>}
              {used != null && <p className="rounded-lg bg-green-50 border border-green-200 px-3 py-2 text-lg text-green-900">Usó <strong>{fmtQty(used)} kg</strong></p>}
              <label className="flex items-center gap-3 min-h-11 cursor-pointer">
                <Checkbox className="h-6 w-6" checked={!!lost[it.id]} onCheckedChange={c => { setLost(p => ({ ...p, [it.id]: c === true })); setKg(p => ({ ...p, [it.id]: NaN })); }} />
                <span>La bombona no vuelve: anotar los kilos usados</span>
              </label>
            </div>
          ))}
        </div>
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancelar</Button>
          {rows.length > 0 && (
            <Button className="gap-2" disabled={!ready.length || rows.some(r => r.bad) || save.isPending}
              onClick={() => save.mutate(ready.map(r => ({ id: r.it.id, lost: !!lost[r.it.id], kg: r.v as number })))}>
              {save.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Scale className="h-5 w-5" />} Guardar peso
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
