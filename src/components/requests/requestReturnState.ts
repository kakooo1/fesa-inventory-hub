// Estado de devolución de las herramientas de una solicitud ya retirada
export interface LoanLike {
  returned_at: string | null;
  expected_return: string;
}

interface ItemLike {
  weight_out?: number | null;
  used_kg?: number | null;
}

/** Estado de una solicitud entregada: herramientas prestadas y bombonas de refrigerante. */
export function getReturnState(loans: LoanLike[], items: ItemLike[] = []) {
  const weighed = items.filter(i => i.weight_out != null);
  const late = loans.some(l => !l.returned_at && new Date(l.expected_return) < new Date());
  if (!late && weighed.some(i => i.used_kg == null)) {
    return { key: 'cylinder', label: 'Bombona por devolver', className: 'bg-amber-100 text-amber-900' };
  }
  if (weighed.length > 0 && loans.every(l => l.returned_at)) {
    return { key: 'weighed', label: 'Bombona pesada', className: 'bg-green-100 text-green-800' };
  }
  if (loans.length === 0) {
    return { key: 'picked', label: 'Retirada', className: 'bg-blue-100 text-blue-800' };
  }
  const pending = loans.filter(l => !l.returned_at);
  if (pending.length === 0) {
    return { key: 'returned', label: 'Devuelta', className: 'bg-green-100 text-green-800' };
  }
  const overdue = pending.some(l => new Date(l.expected_return) < new Date());
  if (overdue) {
    return { key: 'overdue', label: 'Devolución vencida', className: 'bg-red-100 text-red-800' };
  }
  return {
    key: 'out',
    label: `Herramientas fuera (${pending.length})`,
    className: 'bg-amber-100 text-amber-800',
  };
}
