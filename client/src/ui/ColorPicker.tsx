import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { cx } from './cx';
import { buttonClass } from './Button';
import { rovingKeyDown } from './roving';

// `swatch*`, `color-*` and `label` are the token classes in index.css. Like Dropdown, the panel is portalled to
// <body> with fixed position, so the floating toolbar and scroll containers cannot clip it.
const COLOR = {
  triggerSwatch: 'swatch swatch-sm',
  popover: 'color-popover',
  heading: 'label',
  name: 'text-parch normal-case tracking-normal',
  grid: 'color-grid',
  swatch: 'swatch',
} as const;

const GAP = 6;
const EDGE = 8;

export interface ColorOption { value: string; name: string }

export interface ColorPickerProps {
  options: readonly ColorOption[];
  /** A value not among the options shows as a swatch named "Custom". */
  value: string;
  onChange: (value: string) => void;
  /** Names the trigger (with the current colour) and the swatch group, e.g. "Drawing colour". */
  label: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Colour button that opens a themed swatch panel (no native picker). The swatches are a radio group:
 * arrows and Home/End move and choose (roving focus), Enter or Space chooses and closes, a click chooses and closes,
 * Escape or Tab closes and returns focus to the trigger, a press outside closes.
 */
export function ColorPicker({ options, value, onChange, label, disabled = false, className }: ColorPickerProps) {
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties>({ visibility: 'hidden' });

  const current = options.find(o => o.value === value);
  const currentName = current?.name ?? 'Custom';

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };
  const choose = (v: string) => { if (v !== value) onChange(v); };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    switch (e.key) {
      // Stop Escape here so an enclosing Dialog does not close too.
      case 'Escape': e.preventDefault(); e.stopPropagation(); close(true); return;
      case 'Tab': e.preventDefault(); close(true); return;
      case 'Enter': case ' ': {
        const v = (document.activeElement as HTMLElement | null)?.dataset.value;
        if (v === undefined) return;
        e.preventDefault();
        choose(v);
        close(true);
        return;
      }
    }
    rovingKeyDown(e, '[role=radio]');
  };

  // Centre the panel on the trigger, above it when there is room (the table toolbar sits at the bottom),
  // kept inside the viewport, and follow the trigger on scroll and resize.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      const panel = panelRef.current;
      if (!r || !panel) return;
      const w = panel.offsetWidth, h = panel.offsetHeight;
      const left = Math.min(Math.max(EDGE, r.left + r.width / 2 - w / 2), window.innerWidth - w - EDGE);
      const up = r.top - GAP - h >= EDGE || r.top > window.innerHeight - r.bottom;
      setPos(up ? { left, bottom: window.innerHeight - r.top + GAP } : { left, top: r.bottom + GAP });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); };
  }, [open]);

  // Opening moves focus to the chosen swatch (or the first), as a radio group's tab stop. It waits for the first
  // placement because focus() on the still visibility:hidden panel fails silently, and runs once per open so a
  // reposition on scroll or resize does not pull focus back while the user is roving.
  const focusedRef = useRef(false);
  useEffect(() => {
    if (!open) { focusedRef.current = false; return; }
    if (pos.visibility === 'hidden' || focusedRef.current) return;
    focusedRef.current = true;
    const radios = panelRef.current?.querySelectorAll<HTMLElement>('[role=radio]');
    (panelRef.current?.querySelector<HTMLElement>('[aria-checked=true]') ?? radios?.[0])?.focus();
  }, [open, pos]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!triggerRef.current?.contains(t) && !panelRef.current?.contains(t)) close(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);

  const tabStop = current ? current.value : options[0]?.value;

  return (
    <>
      <button ref={triggerRef} type="button" disabled={disabled}
        className={buttonClass({ variant: 'ghost', size: 'icon', pressed: open, className })}
        aria-label={`${label}: ${currentName}`} title={`${label}: ${currentName}`}
        aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined}
        onClick={() => { if (open) { close(false); return; } setPos({ visibility: 'hidden' }); setOpen(true); }}>
        <span aria-hidden className={COLOR.triggerSwatch} style={{ backgroundColor: value }} />
      </button>
      {open && createPortal(
        <div ref={panelRef} id={panelId} role="dialog" aria-label={label} className={COLOR.popover} style={pos} onKeyDown={onKeyDown}>
          <p className={COLOR.heading} aria-hidden>{label} · <span className={COLOR.name}>{currentName}</span></p>
          <div role="radiogroup" aria-label={label} className={COLOR.grid}>
            {options.map(o => (
              <button key={o.value} type="button" role="radio" aria-checked={o.value === value} aria-label={o.name} title={o.name}
                data-value={o.value} tabIndex={o.value === tabStop ? 0 : -1}
                className={COLOR.swatch} style={{ backgroundColor: o.value }}
                // A pointer click (detail > 0) chooses and closes; the roving keys' synthetic click (detail 0) only chooses.
                onClick={e => { choose(o.value); if (e.detail > 0) close(true); }} />
            ))}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
