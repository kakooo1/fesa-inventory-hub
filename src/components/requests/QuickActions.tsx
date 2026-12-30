import { Link } from 'react-router-dom';
import { PackagePlus, Hammer, ListChecks, CalendarDays } from 'lucide-react';
import { cn } from '@/lib/utils';

const BIG = [
  { to: '/material-requests?nuevo=material', label: 'Pedir materiales', hint: 'Cosas que se gastan', Icon: PackagePlus, cls: 'bg-blue-50 border-blue-300 text-blue-900' },
  { to: '/material-requests?nuevo=herramienta', label: 'Pedir herramientas', hint: 'En préstamo o por cambio', Icon: Hammer, cls: 'bg-blue-50 border-blue-300 text-blue-900' },
  { to: '/leave', label: 'Pedir permiso', hint: 'O vacaciones', Icon: CalendarDays, cls: 'bg-amber-50 border-amber-300 text-amber-900' },
  { to: '/material-requests', label: 'Mis solicitudes', hint: 'Ver en qué va cada una', Icon: ListChecks, cls: 'bg-green-50 border-green-300 text-green-900' },
];

/** Botones grandes del inicio para técnicos, supervisores y secretaria. */
export function QuickActions({ mineHref = '/material-requests' }: { mineHref?: string }) {
  return (
    <section className="mb-8" aria-label="Qué quieres hacer">
      <h2 className="text-2xl font-bold mb-1">¿Qué necesitas hacer hoy?</h2>
      <p className="text-lg text-muted-foreground mb-4">Pulsa el botón de lo que necesitas.</p>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {BIG.map(({ to, label, hint, Icon, cls }) => (
          <Link
            key={label}
            to={label === 'Mis solicitudes' ? mineHref : to}
            className={cn('rounded-2xl border-2 p-4 sm:p-5 min-h-[130px] flex flex-col items-center justify-center text-center gap-2 transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring', cls)}
          >
            <Icon className="h-10 w-10" aria-hidden="true" />
            <span className="text-xl font-bold leading-tight">{label}</span>
            <span className="text-sm leading-tight">{hint}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
