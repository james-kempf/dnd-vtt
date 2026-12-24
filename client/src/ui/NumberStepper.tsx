// One joined control: − | value | +. `stepper` and `step-btn` are the token classes in index.css.
const STEPPER = {
  wrap: 'stepper h-7',
  button: 'step-btn grid place-items-center h-7 w-7',
  value: 'stat-num text-center w-14',
} as const;

export function NumberStepper({ label, value, onChange, min = 0, max = 999 }: {
  /** Accessible name of the number field; the buttons are "Decrease …" and "Increase …". */
  label: string;
  value: number; onChange: (n: number) => void; min?: number; max?: number;
}) {
  const set = (n: number) => onChange(Math.max(min, Math.min(max, n)));
  return (
    <div className={STEPPER.wrap}>
      <button type="button" aria-label={`Decrease ${label}`} className={STEPPER.button} onClick={() => set(value - 1)}>−</button>
      <input type="number" aria-label={label} className={STEPPER.value} value={value} onChange={e => set(Number(e.target.value) || 0)} />
      <button type="button" aria-label={`Increase ${label}`} className={STEPPER.button} onClick={() => set(value + 1)}>+</button>
    </div>
  );
}
