import { cloneElement, isValidElement, useId, type ReactNode } from 'react';
import { cx } from './cx';
import { Caption } from './Text';

const FIELD = {
  wrap: 'flex flex-col gap-1.5 min-w-0',
  label: 'label',
  hint: 'text-xs text-muted',
} as const;

/** What a Field sets on its control. */
type ControlProps = { id?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string };

/**
 * A labelled control. The caption is a `<label>` tied to the control by id, so the control takes its name
 * from the caption and a click on the caption focuses it. Pass `group` when the child is several controls,
 * such as a Segmented: one label cannot name several controls, so the caption becomes plain text.
 * `error` says why the value is refused: it shows under the control, marks it invalid and becomes its description.
 */
export function Field({ label, hint, error, group = false, className, children }: {
  label: string; hint?: string; className?: string; children: ReactNode;
} & ({ group?: false; error?: string | null } | { group: true; error?: never })) {
  const controlId = useId();
  const errorId = useId();
  const invalid = error ? { 'aria-invalid': true, 'aria-describedby': errorId } : undefined;
  return (
    <div className={cx(FIELD.wrap, className)}>
      {group
        ? <span className={FIELD.label}>{label}</span>
        : <label htmlFor={controlId} className={FIELD.label}>{label}</label>}
      {!group && isValidElement<ControlProps>(children) ? cloneElement(children, { id: controlId, ...invalid }) : children}
      {hint && <span className={FIELD.hint}>{hint}</span>}
      {error && <Caption tone="enemy" id={errorId}>{error}</Caption>}
    </div>
  );
}
