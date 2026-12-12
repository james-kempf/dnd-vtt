import { cloneElement, isValidElement, useId, type ReactNode } from 'react';
import { cx } from './cx';

const FIELD = {
  wrap: 'flex flex-col gap-1.5 min-w-0',
  label: 'label',
  hint: 'text-xs text-muted',
} as const;

/**
 * A labelled control. The caption is a `<label>` tied to the control by id, so the control takes its name
 * from the caption and a click on the caption focuses it. Pass `group` when the child is several controls,
 * such as a NumberStepper: a single label cannot name several controls, so the caption becomes a plain
 * text node and the group is named by aria-labelledby. The hint is linked by aria-describedby in both modes.
 */
export function Field({ label, hint, group = false, className, children }: {
  label: string; hint?: string; group?: boolean; className?: string; children: ReactNode;
}) {
  const captionId = useId();
  const controlId = useId();
  const hintId = useId();
  const hintEl = hint && <span id={hintId} className={FIELD.hint}>{hint}</span>;

  if (group) {
    return (
      <div role="group" aria-labelledby={captionId} aria-describedby={hint ? hintId : undefined} className={cx(FIELD.wrap, className)}>
        <span id={captionId} className={FIELD.label}>{label}</span>
        {children}
        {hintEl}
      </div>
    );
  }

  const control = isValidElement<{ id?: string; 'aria-describedby'?: string }>(children)
    ? cloneElement(children, { id: controlId, ...(hint ? { 'aria-describedby': hintId } : {}) })
    : children;
  return (
    <div className={cx(FIELD.wrap, className)}>
      <label htmlFor={controlId} className={FIELD.label}>{label}</label>
      {control}
      {hintEl}
    </div>
  );
}
