import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';

interface NumberInputProps extends Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange' | 'type' | 'inputMode'> {
  value: number;
  /** Recibe NaN mientras el campo está vacío o a medio escribir. */
  onChange: (n: number) => void;
  decimal?: boolean;
  negative?: boolean;
}

const show = (n: number) => (Number.isFinite(n) ? String(n).replace('.', ',') : '');
const parse = (s: string) => (/^-?\d+([.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : NaN);

/**
 * Campo de número que se puede borrar entero en el teléfono.
 * Al tocarlo queda todo seleccionado: se escribe 3 encima del 1 y queda 3, no 13.
 */
export function NumberInput({ value, onChange, decimal, negative, onFocus, ...rest }: NumberInputProps) {
  const [text, setText] = useState(show(value));

  // Si el valor cambia desde afuera se muestra; si es lo mismo que se está escribiendo, no se toca
  useEffect(() => {
    setText(t => (Object.is(parse(t), value) ? t : show(value)));
  }, [value]);

  return (
    <Input
      {...rest}
      type="text"
      inputMode={negative ? 'text' : decimal ? 'decimal' : 'numeric'}
      autoComplete="off"
      value={text}
      onFocus={(e) => {
        const el = e.currentTarget;
        requestAnimationFrame(() => el.select());
        onFocus?.(e);
      }}
      onChange={(e) => {
        const clean = e.target.value.replace(decimal ? /[^\d.,-]/g : /[^\d-]/g, '').replace(negative ? /(?!^)-/g : /-/g, '');
        setText(clean);
        onChange(parse(clean));
      }}
    />
  );
}
