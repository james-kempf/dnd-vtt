// Docked initiative tracker. The server rolls initiative; the GM edits order and advances turns.
import { useMemo } from 'react';
import { Flag, ListOrdered, Play, Swords, X } from '../ui/icons';
import { useStore } from '../lib/store';
import { useDeriveRefs } from '../lib/ruleset';
import { live } from '../lib/socket';
import { deriveCharacter } from '../../../shared/character';
import type { Combat, Token, MonsterDef } from '../../../shared/types';
import { Button, Chip, Input, Card } from '../ui';

export default function Initiative({ gm, selectedTokens, monsters, collapsed, onToggle }: {
  gm: boolean; selectedTokens: Token[]; monsters: Map<string, MonsterDef>; collapsed: boolean; onToggle: () => void;
}) {
  const combat: Combat = useStore(s => s.combat);
  const characters = useStore(s => s.characters);
  const refs = useDeriveRefs(); // full refs stamped with the ruleset: derived values match the sheet (R2)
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
      <Card as="button" onClick={onToggle} className="px-3 py-2 flex items-center gap-2 text-sm text-muted hover:text-parch" aria-expanded={false}>
        <ListOrdered size={15} /> Initiative {combat.active && <span className="stat-num text-gold">R{combat.round}</span>}
      </Card>
    );
  }

  const currentId = combat.active ? combat.entries[combat.turn]?.tokenId : null;
  return (
    <Card as="section" className="w-64 shadow-xl enter" aria-label="Initiative tracker">
      <header className="flex items-center gap-2 px-3 py-2 border-b border-line-soft">
        <Swords size={15} className="text-gold" />
        <h2 className="font-display text-sm text-parch flex-1">Initiative</h2>
        {combat.active && <Chip tone="gold" className="stat-num">Round {combat.round}</Chip>}
        <Button variant="ghost" size="sm" onClick={onToggle} aria-label="Collapse initiative" aria-expanded={true}><X size={13} /></Button>
      </header>
      <div className="p-2">
        {combat.entries.length === 0 && <p className="text-xs text-muted px-1 py-3">No one is in the fight. Select tokens and roll.</p>}
        <ol className="space-y-1 max-h-72 overflow-auto">
          {combat.entries.map((e, i) => {
            const active = e.tokenId === currentId;
            const onMap = scene?.tokens.find(t => t.id === e.tokenId);
            return (
              <Card as="li" key={e.tokenId} tone={active ? 'rowSelected' : 'row'} className="flex items-center gap-2 px-2 py-1.5 text-sm" aria-current={active ? 'step' : undefined}>
                <span className="stat-num text-muted w-4">{i + 1}</span>
                <span className="flex-1 truncate text-parch">{e.name}{!onMap && <span className="text-muted text-xs"> (off map)</span>}</span>
                {gm ? (
                  <Input type="number" numeric className="w-14 px-1.5 py-0.5 text-center" value={e.initiative} aria-label={`Initiative for ${e.name}`}
                    onChange={ev => live.setCombat(combat.entries.map(x => x.tokenId === e.tokenId ? { ...x, initiative: Number(ev.target.value) || 0 } : { ...x }))} />
                ) : <span className="stat-num text-gold">{e.initiative}</span>}
                {gm && <Button variant="ghost" size="icon-sm" aria-label={`Remove ${e.name}`} onClick={() => live.setCombat(combat.entries.filter(x => x.tokenId !== e.tokenId))}><X size={12} /></Button>}
              </Card>
            );
          })}
        </ol>
      </div>
      {gm && (
        <div className="p-2 pt-0 grid grid-cols-2 gap-1.5">
          <Button variant="gold" size="sm" className="col-span-2" onClick={rollSelected}><Play size={13} /> {selectedTokens.length ? `Roll for ${selectedTokens.length} selected` : 'Roll for all tokens'}</Button>
          <Button size="sm" onClick={() => live.nextTurn()} disabled={!combat.entries.length}><Flag size={13} /> Next turn</Button>
          <Button variant="danger" size="sm" onClick={() => live.endCombat()} disabled={!combat.active && !combat.entries.length}>End</Button>
        </div>
      )}
    </Card>
  );
}
