// Docked initiative tracker. The server rolls initiative; the GM edits order and advances turns.
import { useMemo } from 'react';
import { Flag, ListOrdered, Play, Swords, X } from 'lucide-react';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import { deriveCharacter } from '../../../shared/character';
import type { Combat, Token, MonsterDef } from '../../../shared/types';

export default function Initiative({ gm, selectedTokens, monsters, collapsed, onToggle }: {
  gm: boolean; selectedTokens: Token[]; monsters: Map<string, MonsterDef>; collapsed: boolean; onToggle: () => void;
}) {
  const combat: Combat = useStore(s => s.combat);
  const characters = useStore(s => s.characters);
  const refs = useStore(s => s.refs);
  const scene = useStore(s => s.scene);
  const showToast = useStore(s => s.showToast);

  const bonusFor = useMemo(() => (t: Token): number => {
    if (t.kind === 'pc' && refs) {
      const rec = characters.find(c => String(c.id) === t.refId);
      return rec ? deriveCharacter(rec.data, refs).initiative : 0;
    }
    const m = t.refId ? monsters.get(t.refId) : undefined;
    return m ? Math.floor((m.abilities.dex - 10) / 2) : 0;
  }, [characters, refs, monsters]);

  const rollSelected = () => {
    const pool = selectedTokens.length ? selectedTokens : (scene?.tokens ?? []);
    if (!pool.length) return showToast('Select tokens on the map first.', 'error');
    live.addToCombat(pool.map(t => ({ tokenId: t.id, name: t.name, bonus: bonusFor(t) })));
  };

  if (collapsed) {
    return (
      <button onClick={onToggle} className="panel px-3 py-2 flex items-center gap-2 text-sm text-muted hover:text-parch" aria-expanded={false}>
        <ListOrdered size={15} /> Initiative {combat.active && <span className="stat-num text-gold">R{combat.round}</span>}
      </button>
    );
  }

  const currentId = combat.active ? combat.entries[combat.turn]?.tokenId : null;
  return (
    <section className="panel w-64 shadow-xl enter" aria-label="Initiative tracker">
      <header className="flex items-center gap-2 px-3 py-2 border-b border-line-soft">
        <Swords size={15} className="text-gold" />
        <h2 className="font-display text-sm text-parch flex-1">Initiative</h2>
        {combat.active && <span className="chip text-gold stat-num">Round {combat.round}</span>}
        <button className="btn btn-ghost btn-sm" onClick={onToggle} aria-label="Collapse initiative" aria-expanded={true}><X size={13} /></button>
      </header>
      <div className="p-2">
        {combat.entries.length === 0 && <p className="text-xs text-muted px-1 py-3">No one is in the fight. Select tokens and roll.</p>}
        <ol className="space-y-1 max-h-72 overflow-auto">
          {combat.entries.map((e, i) => {
            const active = e.tokenId === currentId;
            const onMap = scene?.tokens.find(t => t.id === e.tokenId);
            return (
              <li key={e.tokenId} className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors ${active ? 'bg-[#2a2216] border border-gold-deep' : 'border border-transparent'}`} aria-current={active ? 'step' : undefined}>
                <span className="stat-num text-muted w-4">{i + 1}</span>
                <span className="flex-1 truncate text-parch">{e.name}{!onMap && <span className="text-muted text-xs"> (off map)</span>}</span>
                {gm ? (
                  <input type="number" className="input w-14 px-1.5 py-0.5 text-center stat-num" value={e.initiative} aria-label={`Initiative for ${e.name}`}
                    onChange={ev => live.setCombat(combat.entries.map(x => x.tokenId === e.tokenId ? { ...x, initiative: Number(ev.target.value) || 0 } : { ...x }))} />
                ) : <span className="stat-num text-gold">{e.initiative}</span>}
                {gm && <button className="btn btn-ghost btn-sm !p-1" aria-label={`Remove ${e.name}`} onClick={() => live.setCombat(combat.entries.filter(x => x.tokenId !== e.tokenId))}><X size={12} /></button>}
              </li>
            );
          })}
        </ol>
      </div>
      {gm && (
        <div className="p-2 pt-0 grid grid-cols-2 gap-1.5">
          <button className="btn btn-sm btn-gold col-span-2" onClick={rollSelected}><Play size={13} /> {selectedTokens.length ? `Roll for ${selectedTokens.length} selected` : 'Roll for all tokens'}</button>
          <button className="btn btn-sm" onClick={() => live.nextTurn()} disabled={!combat.entries.length}><Flag size={13} /> Next turn</button>
          <button className="btn btn-sm btn-danger" onClick={() => live.endCombat()} disabled={!combat.active && !combat.entries.length}>End</button>
        </div>
      )}
    </section>
  );
}
