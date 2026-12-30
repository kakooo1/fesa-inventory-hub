import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface Step {
  value: string;
  label: string;
  hint: string;
  Icon: LucideIcon;
  count: number;
  /** Pasos donde la persona tiene que hacer algo: el número sale en rojo. */
  mine?: boolean;
  color: 'amber' | 'blue' | 'green' | 'slate' | 'red' | 'violet';
}

const COLORS: Record<Step['color'], { off: string; on: string }> = {
  amber: { off: 'border-amber-300 bg-amber-50 text-amber-950', on: 'border-amber-600 bg-amber-200 text-amber-950' },
  blue: { off: 'border-blue-300 bg-blue-50 text-blue-950', on: 'border-blue-700 bg-blue-200 text-blue-950' },
  green: { off: 'border-green-300 bg-green-50 text-green-950', on: 'border-green-700 bg-green-200 text-green-950' },
  slate: { off: 'border-sky-200 bg-white text-slate-800', on: 'border-sky-700 bg-sky-100 text-slate-900' },
  red: { off: 'border-red-200 bg-red-50 text-red-950', on: 'border-red-600 bg-red-200 text-red-950' },
  violet: { off: 'border-violet-300 bg-violet-50 text-violet-950', on: 'border-violet-700 bg-violet-200 text-violet-950' },
};

/** Botones grandes de colores para elegir qué solicitudes ver. Reemplazan las pestañas grises. */
export function RequestSteps({ steps, value, onChange }: { steps: Step[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className={cn('grid grid-cols-2 gap-3', steps.length <= 3 ? 'sm:grid-cols-3' : steps.length === 4 ? 'lg:grid-cols-4' : steps.length === 5 ? 'sm:grid-cols-3 xl:grid-cols-5' : 'sm:grid-cols-3 xl:grid-cols-6')}>
      {steps.map(({ value: v, label, hint, Icon, count, mine, color }) => {
        const on = v === value;
        return (
          <button
            key={v}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(v)}
            className={cn(
              'relative flex flex-col justify-start rounded-2xl border-2 p-3 sm:p-4 text-left transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring',
              on ? cn(COLORS[color].on, 'border-[3px] shadow-md') : COLORS[color].off,
            )}
          >
            <div className="flex w-full items-center justify-between gap-2">
              <Icon className="h-8 w-8 shrink-0" aria-hidden="true" />
              <span className={cn('min-w-9 h-9 px-2 rounded-full text-lg font-bold flex items-center justify-center', mine && count > 0 ? 'bg-red-600 text-white' : 'bg-white/80 text-current')}>
                {count}
              </span>
            </div>
            <p className="mt-2 text-lg font-bold leading-tight">{label}</p>
            <p className="text-sm leading-tight mt-0.5">{hint}</p>
            {on && <p className="mt-1 text-sm font-semibold underline underline-offset-4">Estás viendo esto</p>}
          </button>
        );
      })}
    </div>
  );
}
