import { useEffect, useRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { cx } from './cx';

// `check` and `check-box` are the token classes in index.css. The box is the native input itself
// (appearance: none), so keyboard, form and screen reader behaviour stay native.
const CHECKBOX = {
  wrap: 'check',
  box: 'check-box',
  label: 'text-xs text-muted',
} as const;

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'> {
  /** Text beside the box. The whole row is the click target. */
  label?: ReactNode;
  /** Mixed state, shown as a dash. A DOM property only, so it is set after render. */
  indeterminate?: boolean;
}

export function Checkbox({ label, indeterminate = false, ...rest }: CheckboxProps) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = indeterminate; }, [indeterminate]);
  const box = <input ref={ref} type="checkbox" className={CHECKBOX.box} {...rest} />;
  if (!label) return box;
  return (
    <label className={cx(CHECKBOX.wrap, CHECKBOX.label)}>
      {box}
      {label}
    </label>
  );
}
