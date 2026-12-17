// Estado de devolución de las herramientas de una solicitud ya retirada
export interface LoanLike {
  returned_at: string | null;
  expected_return: string;
}

export function getReturnState(loans: LoanLike[]) {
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
