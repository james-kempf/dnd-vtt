// Docked initiative tracker. The server rolls initiative; the GM edits order and advances turns.
import { useMemo } from 'react';
import { Flag, ListOrdered, Play, Swords, X } from '../ui/icons';
import { useStore } from '../lib/store';
import { useDeriveRefs } from '../lib/ruleset';
import { live } from '../lib/socket';
import { deriveCharacter } from '../../../shared/character';
import type { Combat, Token, MonsterDef } from '../../../shared/types';
import { Box, Button, Chip, Icon, Input, Card, Row, H4, P, Caption } from '../ui';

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
      <Card as="button" block={false} onClick={onToggle} gap="sm" className="px-3 py-2 flex items-center text-sm text-muted hover:text-parch">
        <ListOrdered size="md" /> Initiative {combat.active && <P as="span" tone="gold" numeric>R{combat.round}</P>}
      </Card>
    );
  }

  const currentId = combat.active ? combat.entries[combat.turn]?.tokenId : null;
  return (
    <Card as="section" enter className="w-64 shadow-xl">
      <Row as="header" className="px-3 py-2 border-b border-line-soft">
        <Icon icon={Swords} size="md" tone="gold" />
        <H4 as="h2" className="flex-1">Initiative</H4>
        {combat.active && <Chip tone="gold" numeric className="shrink">Round {combat.round}</Chip>}
        <Button variant="ghost" size="sm" onClick={onToggle}><X size="sm" /></Button>
      </Row>
      <Box pad="sm">
        {combat.entries.length === 0 && <Caption className="px-1 py-3">No one is in the fight. Select tokens and roll.</Caption>}
        <ol className="space-y-1 max-h-72 overflow-auto">
          {combat.entries.map((e, i) => {
            const active = e.tokenId === currentId;
            const onMap = scene?.tokens.find(t => t.id === e.tokenId);
            return (
              <Card as="li" key={e.tokenId} surface="row" selected={active} gap="sm" className="flex items-center px-2 py-1.5 text-sm">
                <P as="span" tone="muted" numeric className="w-4">{i + 1}</P>
                <P as="span" tone="parch" className="truncate flex-1">{e.name}{!onMap && <Caption as="span"> (off map)</Caption>}</P>
                {gm ? (
                  <Input type="number" numeric align="center" className="w-14 px-1.5 py-0.5" value={e.initiative}
                    onChange={ev => live.setCombat(combat.entries.map(x => x.tokenId === e.tokenId ? { ...x, initiative: Number(ev.target.value) || 0 } : { ...x }))} />
                ) : <P as="span" tone="gold" numeric>{e.initiative}</P>}
                {gm && <Button variant="ghost" size="sm" icon onClick={() => live.setCombat(combat.entries.filter(x => x.tokenId !== e.tokenId))}><X size="sm" /></Button>}
              </Card>
            );
          })}
        </ol>
      </Box>
      {gm && (
        <div className="p-2 pt-0 grid grid-cols-2 gap-1.5">
          <Button variant="primary" size="sm" className="col-span-2" onClick={rollSelected}><Play size="sm" /> {selectedTokens.length ? `Roll for ${selectedTokens.length} selected` : 'Roll for all tokens'}</Button>
          <Button size="sm" onClick={() => live.nextTurn()} disabled={!combat.entries.length}><Flag size="sm" /> Next turn</Button>
          <Button variant="danger" size="sm" onClick={() => live.endCombat()} disabled={!combat.active && !combat.entries.length}>End</Button>
        </div>
      )}
    </Card>
  );
}
