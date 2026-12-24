// GM quick-edit popover for a token: HP (damage/heal), conditions, size, faction, carried light, visibility.
// It sits beside the token and follows it as the map zooms or the token moves. A press outside it closes it.
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, Trash2, X } from '../ui/icons';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import type { Faction, Token } from '../../../shared/types';
import { Box, Button, Caption, Chip, Field, Input, Card, CardDivider, Checkbox, Dropdown, Grid, Row, H3, H4, P, Label } from '../ui';

const SIZES: { v: 1 | 2 | 3; label: string }[] = [{ v: 1, label: 'Medium 1×1' }, { v: 2, label: 'Large 2×2' }, { v: 3, label: 'Huge 3×3' }];
/** Carried light, as the total radius (bright + dim) in feet: in a dark dynamic-fog scene it lights this far for every player. */
const LIGHTS: { v: number; label: string }[] = [
  { v: 0, label: 'None' }, { v: 10, label: 'Candle (10 ft)' }, { v: 40, label: 'Torch or Light (40 ft)' },
  { v: 45, label: 'Lamp (45 ft)' }, { v: 60, label: 'Lantern (60 ft)' },
];
const FACTIONS: { v: Faction; label: string }[] = [{ v: 'ally', label: 'Ally' }, { v: 'enemy', label: 'Enemy' }, { v: 'neutral', label: 'Neutral' }];

const GAP = 6;
const EDGE = 8;
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));

/** `at`: the token's square (top left and side) in screen pixels of the map area; `view`: the size of that area. */
export default function TokenMenu({ sceneId, token, at, view, onClose }: {
  sceneId: number; token: Token; at: { x: number; y: number; size: number }; view: { w: number; h: number }; onClose: () => void;
}) {
  const conditions = useStore(s => s.refs?.conditions ?? []);
  const amountRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const [adding, setAdding] = useState(false);
  const listId = useId();
  // Measured after every render, before paint: conditions, and what the token has, change the height.
  const [box, setBox] = useState({ w: 280, h: 0 });
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (el && (el.offsetWidth !== box.w || el.offsetHeight !== box.h)) setBox({ w: el.offsetWidth, h: el.offsetHeight });
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // A press anywhere else closes the menu, and still does what it does there. As in useFloatingMenu, the press is
  // marked in the React tree, so one in a Dropdown's list, which renders into document.body, counts as inside.
  const pressedInside = useRef(false);
  useEffect(() => {
    const onDown = () => {
      if (!pressedInside.current) onClose();
      pressedInside.current = false;
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [onClose]);

  const patch = (p: Partial<Token>) => live.patchToken(sceneId, token.id, p);
  const active = conditions.filter(c => token.conditions.includes(c.id));
  const hp = token.hp ?? 0;
  const max = token.maxHp ?? hp;
  const change = (delta: number) => {
    const amt = Number(amountRef.current?.value) || 0;
    if (!amt) return;
    patch({ hp: Math.max(0, Math.min(token.maxHp ?? Infinity, hp + delta * amt)) });
    if (amountRef.current) amountRef.current.value = '';
  };
  const toggleCond = (id: string) => {
    const set = new Set(token.conditions);
    set.has(id) ? set.delete(id) : set.add(id);
    patch({ conditions: [...set] });
  };

  // Its top left corner sits at the token's top right one. Without room there it goes to the token's left side, and
  // where neither side has room it slides over the token. Up or down it moves only as far as it must to stay in view.
  const maxLeft = view.w - box.w - EDGE;
  const right = at.x + at.size + GAP, flipped = at.x - GAP - box.w;
  const left = clamp(right > maxLeft && flipped >= EDGE ? flipped : right, EDGE, Math.max(EDGE, maxLeft));
  const top = clamp(at.y, EDGE, Math.max(EDGE, view.h - box.h - EDGE));

  return (
    <div ref={boxRef} className="absolute z-30" style={{ left, top }} onPointerDown={() => { pressedInside.current = true; }}>
      <Card
        surface="single" enter className="w-[280px] overflow-y-auto overscroll-contain shadow-2xl text-sm"
        style={{ maxWidth: view.w - 2 * EDGE, maxHeight: view.h - 2 * EDGE }}
        onMouseDown={e => e.stopPropagation()}>
        <Row className="mb-3">
          <H4 as="span" className="truncate flex-1">{token.name}</H4>
          <Button variant="ghost" size="sm" aria-label="Close" onClick={onClose}><X size="sm" /></Button>
        </Row>

        {token.hp !== null && (
          <Box className="mb-3">
            <div className="flex items-baseline justify-between mb-1">
              <Label as="span">Hit points</Label>
              <P as="span" tone="parch" numeric><H3 as="span" numeric>{token.hp}</H3><P as="span" tone="muted"> / {max}</P></P>
            </div>
            <div className="flex gap-1.5">
              <Input ref={amountRef} type="number" min={0} numeric width="sm" aria-label="Amount of damage or healing" placeholder="amount" />
              <Button variant="danger" size="sm" className="flex-1" onClick={() => change(-1)}>Damage</Button>
              <Button size="sm" className="flex-1" onClick={() => change(1)}>Heal</Button>
            </div>
            {token.kind === 'monster' && (
              <label className="flex items-center gap-2 mt-2 text-xs text-muted">Max
                <Input type="number" numeric width="sm" value={max} min={1} onChange={e => patch({ maxHp: Math.max(1, Number(e.target.value) || 1), hp: Math.min(hp, Math.max(1, Number(e.target.value) || 1)) })} />
              </label>
            )}
          </Box>
        )}

        <Row justify="space-between" className="mb-1.5">
          <Label as="span">Conditions</Label>
          <Button ref={addRef} size="sm" aria-expanded={adding} aria-controls={listId} onClick={() => setAdding(a => !a)}>
            Add conditions <ChevronDown size="sm" className={adding ? 'rotate-180' : undefined} />
          </Button>
        </Row>
        {/* Collapsed: only what the token has, each chip taking its condition off. Open: every condition, on or off. */}
        <Row id={listId} wrap gap="xs" align="stretch" className="mb-3">
          {adding ? conditions.map(c => {
            const on = token.conditions.includes(c.id);
            return (
              <Chip key={c.id} selected={on} aria-pressed={on} title={c.description} onClick={() => toggleCond(c.id)}>{c.name}</Chip>
            );
          }) : active.map(c => (
            // The chip goes away with its condition, so the focus moves to the button.
            <Chip key={c.id} selected title={c.description} aria-label={`Remove ${c.name}`}
              onClick={() => { toggleCond(c.id); addRef.current?.focus({ preventScroll: true }); }}>{c.name} <X size="sm" /></Chip>
          ))}
          {!adding && !active.length && <Caption>None</Caption>}
        </Row>

        <Grid columns={2} gap="sm" className="mb-3">
          <Field label="Size">
            <Dropdown value={token.size} onChange={size => patch({ size })} options={SIZES.map(s => ({ value: s.v, label: s.label }))} />
          </Field>
          <Field label="Faction">
            <Dropdown value={token.faction} onChange={faction => patch({ faction })} options={FACTIONS.map(f => ({ value: f.v, label: f.label }))} />
          </Field>
        </Grid>
        {token.kind === 'pc' && (
          <Field label="Carried light" className="mb-3">
            <Dropdown value={token.light ?? 0} onChange={light => patch({ light })}
              options={[...LIGHTS, ...(token.light && !LIGHTS.some(l => l.v === token.light) ? [{ v: token.light, label: `${token.light} ft` }] : [])].map(l => ({ value: l.v, label: l.label }))} />
          </Field>
        )}

        <Row wrap>
          <Checkbox label="Hidden from players" checked={token.hidden} onChange={e => patch({ hidden: e.target.checked })} />
          <Checkbox label="Secret layer" checked={token.layer === 'secret'} onChange={e => patch({ layer: e.target.checked ? 'secret' : 'token' })} />
        </Row>

        <CardDivider />
        <Row gap="none" align="stretch" justify="end">
          <Button variant="danger" size="sm" onClick={() => { live.removeToken(sceneId, token.id); onClose(); }}><Trash2 size="sm" /> Remove</Button>
        </Row>
      </Card>
    </div>
  );
}
