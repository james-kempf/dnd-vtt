// GM quick-edit popover for a token: HP (damage/heal), conditions, size, faction, visibility.
import { useEffect, useRef } from 'react';
import { Trash2, X } from 'lucide-react';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import type { Faction, Token } from '../../../shared/types';

const SIZES: { v: 1 | 2 | 3; label: string }[] = [{ v: 1, label: 'Medium 1×1' }, { v: 2, label: 'Large 2×2' }, { v: 3, label: 'Huge 3×3' }];
const FACTIONS: { v: Faction; label: string }[] = [{ v: 'ally', label: 'Ally' }, { v: 'enemy', label: 'Enemy' }, { v: 'neutral', label: 'Neutral' }];

export default function TokenMenu({ sceneId, token, x, y, onClose }: { sceneId: number; token: Token; x: number; y: number; onClose: () => void }) {
  const conditions = useStore(s => s.refs?.conditions ?? []);
  const ref = useRef<HTMLDivElement>(null);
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
    <div ref={ref} role="dialog" aria-label={`${token.name} token`}
      className="absolute z-30 w-[280px] panel shadow-2xl p-3 enter text-sm" style={{ left: Math.max(8, left), top }}
      onMouseDown={e => e.stopPropagation()}>
      <div className="flex items-center gap-2 mb-3">
        <span className="font-display text-parch truncate flex-1">{token.name}</span>
        <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close token menu"><X size={14} /></button>
      </div>

      {token.hp !== null && (
        <div className="mb-3">
          <div className="flex items-baseline justify-between mb-1">
            <span className="label">Hit points</span>
            <span className="stat-num text-parch"><b className="font-display text-lg">{token.hp}</b><span className="text-muted"> / {max}</span></span>
          </div>
          <div className="flex gap-1.5">
            <input ref={amountRef} type="number" min={0} className="input w-20 stat-num" placeholder="amount" aria-label="Amount" />
            <button className="btn btn-sm btn-danger flex-1" onClick={() => change(-1)}>Damage</button>
            <button className="btn btn-sm flex-1" onClick={() => change(1)}>Heal</button>
          </div>
          {token.kind === 'monster' && (
            <label className="flex items-center gap-2 mt-2 text-xs text-muted">Max
              <input type="number" className="input w-20 stat-num" value={max} min={1} onChange={e => patch({ maxHp: Math.max(1, Number(e.target.value) || 1), hp: Math.min(hp, Math.max(1, Number(e.target.value) || 1)) })} aria-label="Maximum hit points" />
            </label>
          )}
        </div>
      )}

      <p className="label mb-1.5">Conditions</p>
      <div className="flex flex-wrap gap-1 mb-3" role="group" aria-label="Conditions">
        {conditions.map(c => {
          const on = token.conditions.includes(c.id);
          return (
            <button key={c.id} aria-pressed={on} title={c.description} onClick={() => toggleCond(c.id)}
              className={`chip transition-colors ${on ? 'border-gold text-gold bg-[#211c14]' : 'hover:text-parch'}`}>{c.name}</button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-2 mb-3">
        <label className="flex flex-col gap-1"><span className="label">Size</span>
          <select className="input sel" value={token.size} onChange={e => patch({ size: Number(e.target.value) as 1 | 2 | 3 })}>
            {SIZES.map(s => <option key={s.v} value={s.v}>{s.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1"><span className="label">Faction</span>
          <select className="input sel" value={token.faction} onChange={e => patch({ faction: e.target.value as Faction })}>
            {FACTIONS.map(f => <option key={f.v} value={f.v}>{f.label}</option>)}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={token.hidden} onChange={e => patch({ hidden: e.target.checked })} /> Hidden from players</label>
        <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={token.layer === 'secret'} onChange={e => patch({ layer: e.target.checked ? 'secret' : 'token' })} /> Secret layer</label>
      </div>

      <div className="mt-3 pt-3 border-t border-line-soft flex justify-end">
        <button className="btn btn-sm btn-danger" onClick={() => { live.removeToken(sceneId, token.id); onClose(); }}><Trash2 size={13} /> Remove</button>
      </div>
    </div>
  );
}
