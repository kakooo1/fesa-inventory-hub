import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { parseKg } from '@/lib/refrigerant';

interface KiloInputProps {
  value: number;
  /** NaN mientras lo escrito no es un número válido. */
  onChange: (kg: number) => void;
  id?: string;
  'aria-label'?: string;
}

const show = (n: number) => (Number.isFinite(n) && n > 0 ? String(n).replace('.', ',') : '');

/** Campo de kilos: acepta coma o punto y no borra lo que se está escribiendo. */
export function KiloInput({ value, onChange, ...rest }: KiloInputProps) {
  const [text, setText] = useState(show(value));
  return (
    <div className="relative">
      <Input
        {...rest}
        inputMode="decimal"
        placeholder="0,0"
        className="pr-9 text-base"
        value={text}
        onChange={(e) => { setText(e.target.value); onChange(parseKg(e.target.value)); }}
      />
      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true">kg</span>
    </div>
  );
}
