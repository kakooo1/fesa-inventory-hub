import { supabase } from '@/integrations/supabase/client';
import type { MaterialRequestWithItems } from '@/hooks/useDatabase';
import { downloadDeliveryReceipt, type ReceiptLine } from './deliveryReceipt';

/** Arma el comprobante de una solicitud ya entregada (con las firmas guardadas) y lo descarga. */
export async function downloadReceiptForRequest(request: MaterialRequestWithItems) {
  const { data: loans } = await supabase
    .from('loans')
    .select('item_id, expected_return')
    .eq('request_id' as never, request.id as never);
  const dueByItem = new Map<string, string>(
    ((loans || []) as { item_id: string; expected_return: string }[]).map(l => [l.item_id, l.expected_return])
  );

  let delivererName = 'Bodega';
  if (request.picked_up_by) {
    const { data } = await supabase.from('profiles').select('name').eq('user_id', request.picked_up_by).maybeSingle();
    if (data?.name) delivererName = data.name;
  }

  const lines: ReceiptLine[] = (request.material_request_items || [])
    .map(it => ({
      name: it.inventory_items?.name || 'Desconocido',
      quantity: it.quantity_approved ?? it.quantity_requested,
      unit: it.weight_out != null ? 'kg' : it.inventory_items?.unit || '',
      isTool: it.inventory_items?.category === 'tool' || !!it.inventory_items?.returnable,
      isExchange: !!it.is_exchange,
      weightOut: it.weight_out ?? null,
      weightIn: it.weight_in ?? null,
      usedKg: it.used_kg ?? null,
      oldReceived: !!it.old_tool_received,
      returnBy: dueByItem.get(it.material_id) ?? null,
    }))
    .filter(l => l.quantity > 0);

  const requesterName = (request as unknown as { profiles?: { name?: string } }).profiles?.name || 'Sin nombre';

  await downloadDeliveryReceipt({
    requestId: request.id,
    folio: request.folio,
    deliveredAt: request.picked_up_at || request.updated_at,
    receiverName: request.receiver_name || requesterName,
    delivererName,
    neededBy: request.needed_by,
    notes: request.notes,
    taskNumber: request.task_number,
    lines,
    receiverSignature: request.receiver_signature,
    delivererSignature: request.deliverer_signature,
  });
}
