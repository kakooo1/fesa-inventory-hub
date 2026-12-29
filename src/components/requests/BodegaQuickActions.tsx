import { Link } from 'react-router-dom';
import { ClipboardList, Fuel, Hammer, PackageCheck, PackageSearch, Truck, Undo2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLoans, useMaterialRequests } from '@/hooks/useDatabase';
import { cylinderOut } from '@/lib/refrigerant';
import { usePendingReturns } from '@/hooks/useSurplus';

/** Accesos rápidos del bodeguero: botones grandes con lo que tiene pendiente. */
export function BodegaQuickActions() {
  const { data: requests = [] } = useMaterialRequests();
  const { data: loans = [] } = useLoans();
  const { data: returns = [] } = usePendingReturns();

  const actions = [
    { to: '/material-requests?tab=aprobadas', label: 'Preparar pedidos', hint: 'Aprobados por el jefe', Icon: ClipboardList, n: requests.filter(r => r.status === 'approved' && !r.ready_for_pickup).length },
    { to: '/material-requests?tab=listos', label: 'Entregar', hint: 'Con firma', Icon: PackageCheck, n: requests.filter(r => r.status === 'approved' && r.ready_for_pickup).length },
    { to: '/devoluciones', label: 'Recibir sobrante', hint: 'Y pesar bombonas', Icon: Undo2,
      n: new Set([...returns.map(r => r.request_id), ...requests.filter(r => r.status === 'returned' && r.material_request_items?.some(cylinderOut)).map(r => r.id)]).size },
    { to: '/loans', label: 'Herramientas prestadas', hint: 'Marcar devueltas', Icon: Hammer, n: loans.filter(l => !l.returned_at).length },
    { to: '/fuel?abrir=carga', label: 'Cargar petróleo', hint: 'Descontar lo que cargó un vehículo', Icon: Fuel, n: 0 },
    { to: '/fuel?abrir=solicitar', label: 'Solicitar petróleo', hint: 'Cuando queda poco en el estanque', Icon: Truck, n: 0 },
    { to: '/materials', label: 'Ver stock', hint: 'Buscar un material', Icon: PackageSearch, n: 0 },
  ];

  return (
    <section className="mb-8" aria-label="Accesos rápidos">
      <h2 className="text-2xl font-bold mb-4">Accesos rápidos</h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {actions.map(({ to, label, hint, Icon, n }) => (
          <Link
            key={label}
            to={to}
            className={cn(
              'relative rounded-2xl border-2 p-4 min-h-[130px] flex flex-col items-center justify-center text-center gap-2 transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring',
              n > 0 ? 'border-amber-400 bg-amber-50 text-amber-950' : 'border-blue-200 bg-blue-50 text-blue-900'
            )}
          >
            {n > 0 && (
              <span className="absolute top-2 right-2 min-w-8 h-8 px-2 rounded-full bg-red-600 text-white text-base font-bold flex items-center justify-center">
                {n}<span className="sr-only"> pendientes</span>
              </span>
            )}
            <Icon className="h-10 w-10" aria-hidden="true" />
            <span className="text-xl font-bold leading-tight">{label}</span>
            <span className="text-sm leading-tight">{hint}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
