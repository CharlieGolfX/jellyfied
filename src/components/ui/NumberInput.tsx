import { useState, type InputHTMLAttributes } from 'react';
import { Input } from './Form';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: number | null;
  onChange: (value: number) => void;
  /** What an empty field means, where that is a value of its own. Otherwise it changes nothing. */
  onEmpty?: () => void;
};

/**
 * A field for a number. It shows what is typed for as long as it is being typed in, so it can be
 * emptied to write something else; leaving it empty puts back the number that was there.
 */
export function NumberInput({ value, onChange, onEmpty, onBlur, ...rest }: Props) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Input
      {...rest}
      type="number"
      value={typed ?? value ?? ''}
      onChange={(e) => {
        const text = e.target.value;
        setTyped(text);
        if (text === '') onEmpty?.();
        else if (Number.isFinite(Number(text))) onChange(Number(text));
      }}
      onBlur={(e) => {
        setTyped(null);
        onBlur?.(e);
      }}
    />
  );
}
