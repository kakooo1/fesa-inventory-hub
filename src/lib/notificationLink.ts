/** A qué sección lleva un aviso, según su tipo y el rol de quien lo ve. Misma regla que functions/api/notify.js */
export interface NotificationLike {
  title?: string | null;
  notification_type?: string | null;
  material_request_id?: string | null;
  leave_request_id?: string | null;
  fuel_request_id?: string | null;
  vehicle_id?: string | null;
}

export function notificationPath(n: NotificationLike, role?: string | null): string | null {
  const staff = role === 'admin' || role === 'secretaria' || role === 'bodeguero';
  if (staff && n.title === 'Sobrante por recibir') return '/devoluciones';
  if (n.material_request_id || n.notification_type === 'material_request') return '/material-requests';
  if (n.leave_request_id || n.notification_type === 'leave') return '/leave';
  if (n.notification_type === 'fuel') {
    if (n.fuel_request_id) return staff ? '/fuel' : '/notifications';
    return staff ? '/fuel?tab=compras' : null;
  }
  if (n.vehicle_id || n.notification_type === 'vehicle_report') return '/vehicles';
  return null;
}
