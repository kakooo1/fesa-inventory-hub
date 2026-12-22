import { Undo2, Repeat } from 'lucide-react';
import { cn } from '@/lib/utils';

interface LoanOrExchangeProps {
  /** true: cambio por desgaste, no se devuelve. */
  value: boolean;
  onChange: (isExchange: boolean) => void;
  /** Nombre de la herramienta, para lectores de pantalla. */
  name?: string;
  /** Textos para quien pide o para bodega. */
  staff?: boolean;
}

/** Dos botones grandes: préstamo (se devuelve) o cambio por una gastada (no se devuelve). */
export function LoanOrExchange({ value, onChange, name, staff = false }: LoanOrExchangeProps) {
  const options = [
    { exchange: false, label: staff ? 'Se devuelve' : 'La devuelvo', hint: 'Es un préstamo', Icon: Undo2 },
    { exchange: true, label: 'Es cambio', hint: 'Por una gastada, no se devuelve', Icon: Repeat },
  ];
  return (
    <div className="grid grid-cols-2 gap-2" role="group" aria-label={`Préstamo o cambio${name ? `: ${name}` : ''}`}>
      {options.map(({ exchange, label, hint, Icon }) => {
        const on = value === exchange;
        return (
          <button
            key={label}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(exchange)}
            className={cn(
              'min-h-14 rounded-lg border-2 px-3 py-2 text-left flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              on ? 'border-primary bg-primary/10' : 'border-input bg-background hover:bg-muted'
            )}
          >
            <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block text-base font-semibold leading-tight">{label}</span>
              <span className="block text-sm text-muted-foreground leading-tight">{hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
