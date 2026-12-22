// Floating dice tray at the bottom left of the workspace. A round panel with a wireframe d20 opens a panel of
// wireframe dice; each press adds that die to the pool, the count shows under it. The pool becomes one dice
// expression that goes out through the same live.roll path the old dock tab used, so the 3D dice, the result card and the log entry are unchanged.
import { useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import { live } from '../lib/socket';
import { rollModeFromEvent } from '../lib/rollMode';
import { Button, Checkbox, Segmented, keepSelection } from '../ui';
import { Dices } from '../ui/icons';
import { useFloatingMenu } from './useFloatingMenu';

const DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'] as const;
type Die = (typeof DICE)[number];
type Pool = Record<Die, number>;

// The parser accepts at most 100 dice in one group (shared/dice.ts).
const MAX_PER_DIE = 100;
const EMPTY: Pool = { d4: 0, d6: 0, d8: 0, d10: 0, d12: 0, d20: 0, d100: 0 };

/** The pool as dice notation, e.g. "2d6+1d20". Empty when there is nothing to roll. */
export function poolExpression(pool: Pool): string {
  return DICE.filter(d => pool[d] > 0).map(d => `${pool[d]}${d}`).join('+');
}

// ── Wireframe dice: stroke-only line art in currentColor. viewBox 0 0 48 48. ─────────────────────────────

const pts = (p: [number, number][]) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
const ring = (n: number, r: number, offsetDeg: number): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const a = ((offsetDeg + (360 / n) * i) * Math.PI) / 180;
    return [24 + r * Math.cos(a), 24 + r * Math.sin(a)];
  });
const HEX: [number, number][] = [[24, 3], [42, 13.5], [42, 34.5], [24, 45], [6, 34.5], [6, 13.5]];
const D12_OUTER = ring(10, 21, -90);
const D12_INNER = ring(5, 10.5, -90);

function D10Lines() {
  return (
    <>
      <polygon points="24,3 44,20 44,28 24,45 4,28 4,20" />
      <polygon points="24,3 34,25 24,31 14,25" />
      <path d="M34 25L44 28M14 25L4 28M24 31V45" />
    </>
  );
}

function DieLines({ die }: { die: Die }) {
  switch (die) {
    case 'd4':
      return <><polygon points="24,4 44,41 4,41" /><path d="M24 4V29M24 29L44 41M24 29L4 41" /></>;
    case 'd6':
      return <><polygon points={pts(HEX)} /><path d="M24 24L6 13.5M24 24L42 13.5M24 24V45" /></>;
    case 'd8':
      return <><polygon points={pts(HEX)} /><polygon points="24,3 42,34.5 6,34.5" /></>;
    case 'd10':
      return <D10Lines />;
    case 'd12':
      return (
        <>
          <polygon points={pts(D12_OUTER)} />
          <polygon points={pts(D12_INNER)} />
          {/* Each inner vertex meets every other outer vertex. */}
          <path d={D12_INNER.map(([x, y], i) => `M${x.toFixed(1)} ${y.toFixed(1)}L${D12_OUTER[i * 2][0].toFixed(1)} ${D12_OUTER[i * 2][1].toFixed(1)}`).join('')} />
        </>
      );
    case 'd20':
      return (
        <>
          <polygon points={pts(HEX)} />
          <polygon points="24,14 36,32 12,32" />
          <path d="M24 14L24 3M24 14L6 13.5M24 14L42 13.5M36 32L42 13.5M36 32L42 34.5M36 32L24 45M12 32L6 13.5M12 32L6 34.5M12 32L24 45" />
        </>
      );
    case 'd100':
      // Percentile: a pair of d10s, the tens die set back behind the units die.
      return (
        <>
          <g transform="translate(1 2) scale(0.62)" opacity="0.7"><D10Lines /></g>
          <g transform="translate(17 16) scale(0.62)"><D10Lines /></g>
        </>
      );
  }
}

export function DieGlyph({ die, className }: { die: Die; className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} fill="none" stroke="currentColor" strokeWidth={1.6}
      strokeLinejoin="round" strokeLinecap="round" focusable="false">
      <DieLines die={die} />
    </svg>
  );
}

// ── The menu ─────────────────────────────────────────────────────────────────────────────────────────────

export default function DiceMenu() {
  const { open, fabRef, panelRef, dockProps, fabProps } = useFloatingMenu('dice', '.die-btn');
  return (
    <div className="dice-dock" {...dockProps}>
      {open && <DicePanel panelRef={panelRef} />}
      <button ref={fabRef} type="button" className="dice-fab panel panel-round card-hover" title="Dice roller" {...fabProps}>
        <DieGlyph die="d20" className="h-8 w-8" />
      </button>
    </div>
  );
}

function DicePanel({ panelRef }: { panelRef: RefObject<HTMLDivElement | null> }) {
  const [pool, setPool] = useState<Pool>({ ...EMPTY, d20: 1 });
  const [mode, setMode] = useState<'normal' | 'advantage' | 'disadvantage'>('normal');
  const [whisper, setWhisper] = useState(false);

  const expr = poolExpression(pool);
  const bump = (d: Die, by: 1 | -1) => setPool(p => ({ ...p, [d]: Math.max(0, Math.min(MAX_PER_DIE, p[d] + by)) }));
  // Ctrl/Cmd+click rolls with disadvantage and Shift+click with advantage for this roll only; the server applies it to a lone d20.
  const roll = (e: MouseEvent) => { if (expr) live.roll({ expression: expr, label: '', mode: rollModeFromEvent(e, mode), whisper }); };

  return (
    <div ref={panelRef} className="dice-menu panel">
      <div className="grid grid-cols-4 gap-1.5">
        {DICE.map(d => <DieButton key={d} die={d} count={pool[d]} onAdd={() => bump(d, 1)} onRemove={() => bump(d, -1)} />)}
        <Button size="sm" variant="ghost" className="self-center" onClick={() => setPool(EMPTY)}>Clear</Button>
      </div>
      <Segmented label="Roll mode" value={mode} onChange={setMode} options={[
        { value: 'normal', label: 'Normal' },
        { value: 'advantage', label: 'Advantage' },
        { value: 'disadvantage', label: 'Disadvantage' },
      ]} />
      <Checkbox label="Blind roll (GM only)" checked={whisper} onChange={e => setWhisper(e.target.checked)} />
      <Button variant="primary" block onClick={roll} onMouseDown={keepSelection} disabled={!expr}><Dices size="md" /> Roll</Button>
    </div>
  );
}

function DieButton({ die, count, onAdd, onRemove }: { die: Die; count: number; onAdd: () => void; onRemove: () => void }) {
  const onContext = (e: MouseEvent) => { e.preventDefault(); onRemove(); };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Delete' || e.key === 'Backspace' || e.key === '-') { e.preventDefault(); onRemove(); }
    else if (e.key === '+') { e.preventDefault(); onAdd(); }
  };
  return (
    <div className="die-cell" data-empty={count === 0 || undefined}>
      <button type="button" className="die-btn" onClick={onAdd} onContextMenu={onContext} onKeyDown={onKey}
 title={`${die}: click to add, right-click to remove`}>
        <DieGlyph die={die} className="h-9 w-9" />
        <span className="die-name">{die}</span>
        <span className="die-count stat-num">{count}</span>
      </button>
    </div>
  );
}
