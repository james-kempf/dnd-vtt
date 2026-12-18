// GM quick-edit popover for a token: HP (damage/heal), conditions, size, faction, visibility.
import { useEffect, useRef } from 'react';
import { Trash2, X } from '../ui/icons';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import type { Faction, Token } from '../../../shared/types';
import { Box, Button, Chip, Field, Input, Card, Checkbox, Divider, Dropdown, Grid, Label, Row, Text } from '../ui';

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
      enter className="absolute z-30 w-[280px] shadow-2xl text-sm" style={{ left: Math.max(8, left), top }}
      onMouseDown={e => e.stopPropagation()}>
      <Row className="mb-3">
        <Text as="span" font="display" tone="parch" truncate className="flex-1">{token.name}</Text>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close token menu"><X size="sm" /></Button>
      </Row>

      {token.hp !== null && (
        <Box mb="md">
          <div className="flex items-baseline justify-between mb-1">
            <Label as="span">Hit points</Label>
            <Text as="span" numeric tone="parch"><b className="font-display text-lg">{token.hp}</b><Text as="span" tone="muted"> / {max}</Text></Text>
          </div>
          <div className="flex gap-1.5">
            <Input ref={amountRef} type="number" min={0} numeric width="20" placeholder="amount" aria-label="Amount" />
            <Button variant="danger" size="sm" grow onClick={() => change(-1)}>Damage</Button>
            <Button size="sm" grow onClick={() => change(1)}>Heal</Button>
          </div>
          {token.kind === 'monster' && (
            <label className="flex items-center gap-2 mt-2 text-xs text-muted">Max
              <Input type="number" numeric width="20" value={max} min={1} onChange={e => patch({ maxHp: Math.max(1, Number(e.target.value) || 1), hp: Math.min(hp, Math.max(1, Number(e.target.value) || 1)) })} aria-label="Maximum hit points" />
            </label>
          )}
        </Box>
      )}

      <Label className="mb-1.5">Conditions</Label>
      <Row wrap gap="xs" align="stretch" className="mb-3" role="group" aria-label="Conditions">
        {conditions.map(c => {
          const on = token.conditions.includes(c.id);
          return (
            <Chip key={c.id} as="button" selected={on} aria-pressed={on} title={c.description} onClick={() => toggleCond(c.id)}
              className="transition-colors">{c.name}</Chip>
          );
        })}
      </Row>

      <Grid columns={2} gap="sm" className="mb-3">
        <Field label="Size">
          <Dropdown value={token.size} onChange={size => patch({ size })} options={SIZES.map(s => ({ value: s.v, label: s.label }))} />
        </Field>
        <Field label="Faction">
          <Dropdown value={token.faction} onChange={faction => patch({ faction })} options={FACTIONS.map(f => ({ value: f.v, label: f.label }))} />
        </Field>
      </Grid>

      <Row wrap>
        <Checkbox label="Hidden from players" checked={token.hidden} onChange={e => patch({ hidden: e.target.checked })} />
        <Checkbox label="Secret layer" checked={token.layer === 'secret'} onChange={e => patch({ layer: e.target.checked ? 'secret' : 'token' })} />
      </Row>

      <Divider orientation="horizontal" pad="md" className="mt-3">
        <Row gap="none" align="stretch" justify="end">
          <Button variant="danger" size="sm" onClick={() => { live.removeToken(sceneId, token.id); onClose(); }}><Trash2 size="sm" /> Remove</Button>
        </Row>
      </Divider>
    </Card>
  );
}
