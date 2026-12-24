import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';

export interface MaterialReturn {
  id: string;
  request_id: string;
  request_item_id: string;
  declared: number | null;
  received: number | null;
  status: 'pending' | 'received' | 'rejected';
  note: string | null;
  declared_by_name: string | null;
  received_by_name: string | null;
  created_at: string;
  received_at: string | null;
}

/** Sobrantes de una solicitud. */
export function useRequestReturns(requestId?: string | null) {
  return useQuery({
    queryKey: ['material-returns', requestId],
    enabled: !!requestId,
    queryFn: async () => {
      const { data, error } = await supabase.from('material_returns' as never).select('*').eq('request_id', requestId as never).order('created_at');
      if (error) throw error;
      return (data || []) as unknown as MaterialReturn[];
    },
  });
}

/** Sobrantes avisados que bodega todavía no recibe. */
export function usePendingReturns(enabled = true) {
  return useQuery({
    queryKey: ['material-returns', 'pending'],
    enabled,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('material_returns' as never).select('*').eq('status', 'pending' as never).order('created_at');
      if (error) throw error;
      return (data || []) as unknown as MaterialReturn[];
    },
  });
}

export function useReturnSurplus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { requestId: string; items: { id: string; quantity: number }[]; receive: boolean; note?: string }) => {
      const { error } = await supabase.rpc('return_surplus' as never, {
        p_request_id: p.requestId, p_items: p.items, p_receive: p.receive, p_note: p.note || null,
      } as never);
      if (error) throw error;
    },
    onSuccess: (_d, p) => {
      ['material-returns', 'inventory-items', 'stock-history', 'notifications'].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
      toast.success(p.receive ? 'Sobrante recibido. El stock ya se actualizó.' : 'Listo, le avisamos a bodega. Lleva el sobrante para que lo reciban.');
    },
    onError: (e) => { toast.error('No se pudo guardar: ' + ((e as { message?: string }).message || 'error')); },
  });
}

/** Cuánto se entregó, volvió y quedó avisado de un producto de la solicitud. */
export function surplusOf(itemId: string, delivered: number, returns: MaterialReturn[]) {
  const mine = returns.filter(r => r.request_item_id === itemId);
  const back = mine.filter(r => r.status === 'received').reduce((s, r) => s + Number(r.received || 0), 0);
  const pending = Number(mine.find(r => r.status === 'pending')?.declared || 0);
  return { back, pending, max: Math.round((delivered - back) * 1000) / 1000 };
}
