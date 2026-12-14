import { useEffect, useRef, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { cx } from './cx';

// `check` and `check-box` are the token classes in index.css. The box is the native input itself
// (appearance: none), so keyboard, form and screen reader behaviour stay native.
const CHECKBOX = {
  wrap: 'check',
  box: 'check-box',
  label: 'text-xs text-muted',
} as const;

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** Text beside the box. The whole row is the click target. Without it, pass `aria-label`. */
  label?: ReactNode;
  /** Mixed state, shown as a dash. A DOM property only, so it is set after render. */
  indeterminate?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function Checkbox({ label, indeterminate = false, className, ref, ...rest }: CheckboxProps) {
  const inner = useRef<HTMLInputElement>(null);
  useEffect(() => { if (inner.current) inner.current.indeterminate = indeterminate; }, [indeterminate]);
  const setRef = (el: HTMLInputElement | null) => {
    inner.current = el;
    if (typeof ref === 'function') ref(el);
    else if (ref) ref.current = el;
  };
  const box = <input ref={setRef} type="checkbox" className={cx(CHECKBOX.box, !label && className)} {...rest} />;
  if (!label) return box;
  return (
    <label className={cx(CHECKBOX.wrap, CHECKBOX.label, className)}>
      {box}
      {label}
    </label>
  );
}
