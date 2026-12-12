// GM quick-edit popover for a token: HP (damage/heal), conditions, size, faction, visibility.
import { useEffect, useRef } from 'react';
import { Trash2, X } from 'lucide-react';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import type { Faction, Token } from '../../../shared/types';
import { Button, Chip, Field, Input, Card, Select, Grid, Row } from '../ui';

const SIZES: { v: 1 | 2 | 3; label: string }[] = [{ v: 1, label: 'Medium 1×1' }, { v: 2, label: 'Large 2×2' }, { v: 3, label: 'Huge 3×3' }];
const FACTIONS: { v: Faction; label: string }[] = [{ v: 'ally', label: 'Ally' }, { v: 'enemy', label: 'Enemy' }, { v: 'neutral', label: 'Neutral' }];

export default function TokenMenu({ sceneId, token, x, y, onClose }: { sceneId: number; token: Token; x: number; y: number; onClose: () => void }) {
  const conditions = useStore(s => s.refs?.conditions ?? []);
  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const patch = (p: Partial<Token>) => live.patchToken(sceneId, token.id, p);
  const hp = token.hp ?? 0;
  const max = token.maxHp ?? hp;
  const change = (delta: number) => {
    const amt = Number(amountRef.current?.value) || 0;
    if (!amt) return;
    patch({ hp: Math.max(0, Math.min(max + 999, hp + delta * amt)) });
    if (amountRef.current) amountRef.current.value = '';
  };
  const toggleCond = (id: string) => {
    const set = new Set(token.conditions);
    set.has(id) ? set.delete(id) : set.add(id);
    patch({ conditions: [...set] });
  };

  // Keep the popover on screen.
  const left = Math.min(x + 14, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 300);
  const top = Math.max(8, y - 20);

  return (
    <Card role="dialog" aria-label={`${token.name} token`}
      className="absolute z-30 w-[280px] shadow-2xl p-3 enter text-sm" style={{ left: Math.max(8, left), top }}
      onMouseDown={e => e.stopPropagation()}>
      <Row className="mb-3">
        <span className="font-display text-parch truncate flex-1">{token.name}</span>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close token menu"><X size={14} /></Button>
      </Row>

      {token.hp !== null && (
        <div className="mb-3">
          <div className="flex items-baseline justify-between mb-1">
            <span className="label">Hit points</span>
            <span className="stat-num text-parch"><b className="font-display text-lg">{token.hp}</b><span className="text-muted"> / {max}</span></span>
          </div>
          <div className="flex gap-1.5">
            <Input ref={amountRef} type="number" min={0} numeric className="w-20" placeholder="amount" aria-label="Amount" />
            <Button variant="danger" size="sm" className="flex-1" onClick={() => change(-1)}>Damage</Button>
            <Button size="sm" className="flex-1" onClick={() => change(1)}>Heal</Button>
          </div>
          {token.kind === 'monster' && (
            <label className="flex items-center gap-2 mt-2 text-xs text-muted">Max
              <Input type="number" numeric className="w-20" value={max} min={1} onChange={e => patch({ maxHp: Math.max(1, Number(e.target.value) || 1), hp: Math.min(hp, Math.max(1, Number(e.target.value) || 1)) })} aria-label="Maximum hit points" />
            </label>
          )}
        </div>
      )}

      <p className="label mb-1.5">Conditions</p>
      <div className="flex flex-wrap gap-1 mb-3" role="group" aria-label="Conditions">
        {conditions.map(c => {
          const on = token.conditions.includes(c.id);
          return (
            <Chip key={c.id} as="button" tone={on ? 'selected' : 'plain'} interactive={!on} aria-pressed={on} title={c.description} onClick={() => toggleCond(c.id)}
              className="transition-colors">{c.name}</Chip>
          );
        })}
      </div>

      <Grid columns={2} gap="sm" className="mb-3">
        <Field label="Size">
          <Select value={token.size} onChange={e => patch({ size: Number(e.target.value) as 1 | 2 | 3 })}>
            {SIZES.map(s => <option key={s.v} value={s.v}>{s.label}</option>)}
          </Select>
        </Field>
        <Field label="Faction">
          <Select value={token.faction} onChange={e => patch({ faction: e.target.value as Faction })}>
            {FACTIONS.map(f => <option key={f.v} value={f.v}>{f.label}</option>)}
          </Select>
        </Field>
      </Grid>

      <Row wrap>
        <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={token.hidden} onChange={e => patch({ hidden: e.target.checked })} /> Hidden from players</label>
        <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={token.layer === 'secret'} onChange={e => patch({ layer: e.target.checked ? 'secret' : 'token' })} /> Secret layer</label>
      </Row>

      <div className="mt-3 pt-3 border-t border-line-soft flex justify-end">
        <Button variant="danger" size="sm" onClick={() => { live.removeToken(sceneId, token.id); onClose(); }}><Trash2 size={13} /> Remove</Button>
      </div>
    </Card>
  );
}
