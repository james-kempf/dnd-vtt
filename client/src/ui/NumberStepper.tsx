import { cx } from './cx';
import type { Size } from './size';

// One joined control: − | value | +. Sizes set the box height, the button width and the value width.
const STEPPER = {
  size: {
    sm: { box: 'h-7', button: 'w-7', value: 'w-14' },
    md: { box: 'h-9', button: 'w-9', value: 'w-16' },
  },
  button: 'step-btn grid place-items-center',
  value: 'stat-num text-center',
} as const;

export type StepperSize = Extract<Size, keyof typeof STEPPER.size>;

export function NumberStepper({ value, onChange, min = 0, max = 999, label, size = 'sm' }: {
  value: number; onChange: (n: number) => void; min?: number; max?: number; label: string; size?: StepperSize;
}) {
  const clamp = (n: number) => Math.max(min, Math.min(max, n));
  const s = STEPPER.size[size];
  return (
    <div className={cx('stepper', s.box)} role="group" aria-label={label}>
      <button type="button" className={cx(STEPPER.button, s.box, s.button)} onClick={() => onChange(clamp(value - 1))} aria-label={`Decrease ${label}`}>−</button>
      <input
        className={cx(STEPPER.value, s.value)}
        type="number" value={value} aria-label={label}
        onChange={e => onChange(clamp(Number(e.target.value) || 0))}
      />
      <button type="button" className={cx(STEPPER.button, s.box, s.button)} onClick={() => onChange(clamp(value + 1))} aria-label={`Increase ${label}`}>+</button>
    </div>
  );
}
