import { useState } from 'react';
import { Check, ChevronsUpDown, Search } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { cn } from '@/lib/utils';
import { isRefrigerant } from '@/lib/refrigerant';
import { useAuth } from '@/contexts/AuthContext';
import type { InventoryItem } from '@/hooks/useDatabase';

const CATEGORY_LABELS: Record<InventoryItem['category'], string> = {
  material: 'Material',
  tool: 'Herramienta',
  equipment: 'Equipo',
  clothing: 'Ropa',
  epp: 'EPP',
};

const CATEGORY_ORDER: InventoryItem['category'][] = ['material', 'tool', 'epp', 'clothing', 'equipment'];

/** Quita tildes para que "camion" encuentre "Camión". */
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

interface MaterialPickerProps {
  items: InventoryItem[];
  value: string;
  onChange: (id: string) => void;
  /** Ids ya elegidos en otras filas: se muestran marcados para no repetirlos. */
  takenIds?: string[];
  placeholder?: string;
}

/** Selector con buscador: se escribe parte del nombre y aparecen las coincidencias. */
export function MaterialPicker({ items, value, onChange, takenIds = [], placeholder = 'Buscar material…' }: MaterialPickerProps) {
  const { userProfile } = useAuth();
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState<'all' | InventoryItem['category']>('all');
  const selected = items.find(i => i.id === value);

  const present = CATEGORY_ORDER.filter(c => items.some(i => i.category === c));
  const groups = present
    .filter(c => cat === 'all' || c === cat)
    .map(c => ({ cat: c, list: items.filter(i => i.category === c) }));

  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          className={cn(
            'flex min-h-11 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-1.5 text-left text-base',
            'focus:outline-none focus:ring-2 focus:ring-ring',
            !selected && 'text-muted-foreground'
          )}
        >
          <span className="flex items-center gap-2 min-w-0">
            {!selected && <Search className="h-4 w-4 shrink-0" />}
            <span className="break-words leading-snug">{selected ? selected.name : placeholder}</span>
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="p-0 w-[--radix-popover-trigger-width] min-w-[300px] max-w-[95vw]" align="start">
        <Command
          filter={(itemValue, search) => (plain(itemValue).includes(plain(search)) ? 1 : 0)}
        >
          <CommandInput placeholder="Escribe para buscar (ej: guante, taladro)…" className="h-11 text-base" />
          {present.length > 1 && (
            <div className="flex flex-wrap gap-1.5 border-b px-2 py-2">
              {(['all', ...present] as const).map(c => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCat(c)}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                    cat === c ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted'
                  )}
                >
                  {c === 'all' ? `Todos (${items.length})` : `${CATEGORY_LABELS[c]} (${items.filter(i => i.category === c).length})`}
                </button>
              ))}
            </div>
          )}
          <CommandList className="max-h-72">
            <CommandEmpty>No se encontró nada con ese nombre{cat !== 'all' ? ` en ${CATEGORY_LABELS[cat]}` : ''}.</CommandEmpty>
            {groups.map(({ cat, list }) => (
              <CommandGroup key={cat} heading={CATEGORY_LABELS[cat]}>
                {list.map(item => {
                  const taken = takenIds.includes(item.id) && item.id !== value;
                  const noStock = item.available_quantity <= 0;
                  const hideQty = userProfile?.role === 'technician';
                  return (
                    <CommandItem
                      key={item.id}
                      value={`${item.name} ${CATEGORY_LABELS[item.category]} ${item.id}`}
                      disabled={taken}
                      onSelect={() => {
                        onChange(item.id);
                        setOpen(false);
                      }}
                      className="py-2.5 items-start"
                    >
                      <Check className={cn('mr-2 mt-0.5 h-4 w-4 shrink-0', value === item.id ? 'opacity-100' : 'opacity-0')} />
                      <span className="flex-1 min-w-0 break-words leading-snug">{item.name}</span>
                      {(item.returnable || item.category === 'tool') && (
                        <span className="ml-2 shrink-0 rounded-full bg-blue-100 text-blue-800 text-[10px] px-1.5 py-0.5">se devuelve</span>
                      )}
                      <span className={cn('ml-2 shrink-0 text-xs', noStock ? 'text-red-600' : hideQty ? 'text-green-700 font-medium' : 'text-muted-foreground')}>
                        {taken ? 'ya agregado' : noStock ? 'sin stock' : hideQty ? 'en stock' : `${item.available_quantity.toLocaleString('es-CL', { maximumFractionDigits: 3 })} ${isRefrigerant(item.name) ? 'kg' : item.unit}`}
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
