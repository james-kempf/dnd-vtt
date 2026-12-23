// Turn tracker: a strip of portraits across the top of the map, one per turn in initiative order. The server rolls,
// bundles creatures of one type into a turn, and steps the order (shared/initiative.ts); this only shows what it sends.
// Pressing a portrait lists who acts in that turn; the GM's other actions are in the strip's menu.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowLeft, ArrowRight, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Crosshair, EyeOff, Settings2, Skull, Split, Swords, Undo2, X } from '../ui/icons';
import { useStore } from '../lib/store';
import { useDeriveRefs } from '../lib/ruleset';
import { live } from '../lib/socket';
import { bus } from '../lib/bus';
import { deriveCharacter } from '../../../shared/character';
import { bundleKey, isDown, turnName } from '../../../shared/initiative';
import type { CombatTurn, MonsterDef, Token } from '../../../shared/types';
import { Button, Caption, Card, CardDivider, Chip, Column, H4, Icon, Input, Label, Popover, ProgressBar, Row, P, TurnPortrait, TURN_SIDES, confirmDialog, type TurnSide } from '../ui';

const TRACKER = {
  region: '@container flex w-full min-w-0 justify-center',
  // Only as tall as its text and buttons: the portraits hang over its foot (`.turn-order` in index.css).
  card: 'pointer-events-auto relative flex w-full items-center gap-2 shadow-xl @sm:w-auto @sm:max-w-full @lg:gap-3',
  now: 'min-w-0 flex-1 @sm:w-20 @sm:flex-none @lg:w-28',
  // Icon buttons as low as the text beside them.
  icon: 'min-h-0',
} as const;

/** Where a turn stands, from the tokens this viewer has (`undefined`: not on the scene they have open). */
function readTurn(turn: CombatTurn, tokenOf: (id: string) => Token | undefined) {
  const tokens = turn.members.map(m => tokenOf(m.tokenId));
  const down = tokens.filter(t => t && isDown(t)).length;
  const sides = new Set(turn.members.map(m => m.faction ?? 'neutral'));
  const side: TurnSide = sides.size === 1 ? [...sides][0] : 'mixed';
  const healthy = tokens.filter(t => t && t.hp !== null && t.maxHp);
  const max = healthy.reduce((n, t) => n + t!.maxHp!, 0);
  return {
    name: turnName(turn), side, down, standing: turn.members.length - down,
    hp: max ? Math.max(0, Math.min(1, healthy.reduce((n, t) => n + t!.hp!, 0) / max)) : null,
    portrait: turn.members.find(m => m.portrait)?.portrait ?? null,
    concealed: tokens.every(t => t && (t.hidden || t.layer === 'secret')),
  };
}

export default function Initiative({ gm, selectedTokens, monsters, collapsed, onToggle }: {
  gm: boolean; selectedTokens: Token[]; monsters: Map<string, MonsterDef>; collapsed: boolean; onToggle: () => void;
}) {
  const combat = useStore(s => s.combat);
  const characters = useStore(s => s.characters);
  const myId = useStore(s => s.identity?.characterId ?? null);
  const refs = useDeriveRefs(); // full refs stamped with the ruleset: derived values match the sheet (R2)
  const scene = useStore(s => s.scene);
  const showToast = useStore(s => s.showToast);
  const [open, setOpen] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const order = useRef<HTMLOListElement>(null);

  const tokens = useMemo(() => new Map((scene?.tokens ?? []).map(t => [t.id, t])), [scene?.tokens]);
  const tokenOf = (id: string) => tokens.get(id);
  const { turns } = combat;
  const now = turns.find(t => t.id === combat.current);
  const openTurn = open && turns.find(t => t.id === open.id);

  // Keep the turn that is up in the middle of the strip: when it changes, and when the strip changes width.
  useEffect(() => {
    const el = order.current;
    if (!el) return;
    const centre = (behavior: ScrollBehavior) => {
      const at = el.querySelector<HTMLElement>('[aria-current]')?.closest('li');
      if (at) el.scrollTo({ left: at.offsetLeft - (el.clientWidth - at.offsetWidth) / 2, behavior });
    };
    centre(matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => { if (el.clientWidth !== width) { width = el.clientWidth; centre('auto'); } });
    ro.observe(el);
    return () => ro.disconnect();
  }, [combat.current, turns.length, collapsed]);

  // The turn whose panel is open left the fight: close it, and hand focus back to the strip.
  const lost = !!open && !openTurn;
  useEffect(() => {
    if (!lost) return;
    setOpen(null);
    order.current?.querySelector<HTMLElement>('button[tabindex="0"]')?.focus();
  }, [lost]);

  const bonusFor = (t: Token): number => {
    if (t.kind === 'pc' && refs) {
      const rec = characters.find(c => String(c.id) === t.refId);
      return rec ? deriveCharacter(rec.data, refs).initiative : 0;
    }
    const m = t.refId ? monsters.get(t.refId) : undefined;
    return m ? Math.floor((m.abilities.dex - 10) / 2) : 0;
  };
  const roll = (pool: Token[]) => {
    if (!pool.length) return showToast('Place tokens on the map first.', 'error');
    live.addToCombat(pool.map(t => ({ tokenId: t.id, bonus: bonusFor(t) })));
  };

  if (!turns.length) {
    if (!gm) return null;
    return (
      <Card surface="single" className="pointer-events-auto shadow-xl">
        <Button size="sm" onClick={() => roll(selectedTokens.length ? selectedTokens : scene?.tokens ?? [])}>
          <Swords size="sm" /> {selectedTokens.length ? `Roll initiative for ${selectedTokens.length} selected` : 'Roll initiative for all'}
        </Button>
      </Card>
    );
  }

  const nowName = now ? turnName(now) : '';
  const mine = !gm && myId !== null && !!now?.members.some(m => m.kind === 'pc' && tokenOf(m.tokenId)?.refId === String(myId));
  const acting = now ? readTurn(now, tokenOf).standing || now.members.length : 0;
  const nowLabel = mine ? 'Your turn' : `${nowName}${acting > 1 ? ` ×${acting}` : ''}`;
  const announce = <span role="status" className="sr-only">{`Round ${combat.round}. ${mine ? 'Your turn.' : `${nowName} acts.`}`}</span>;

  if (collapsed) {
    return (
      <div className="min-w-0">
        <Card as="button" surface="single" block={false} onClick={onToggle} aria-expanded={false} title="Show the turn order"
          className="pointer-events-auto flex max-w-full items-center gap-2 shadow-xl">
          <Icon icon={Swords} size="md" tone="gold" />
          <Label as="span" className="shrink-0">Round {combat.round}</Label>
          <P as="span" tone={mine ? 'gold' : 'parch'} className="truncate">{nowLabel}</P>
          <Icon icon={ChevronDown} size="sm" tone="muted" shrink />
        </Card>
        {announce}
      </div>
    );
  }

  const inFight = new Set(turns.flatMap(t => t.members.map(m => m.tokenId)));
  const waiting = (scene?.tokens ?? []).filter(t => !inFight.has(t.id));
  const fallen = [...inFight].filter(id => { const t = tokenOf(id); return t && isDown(t); });
  const tabStop = turns.some(t => t.id === focusId) ? focusId : combat.current;
  const act = (fn: () => void) => () => { setMenu(null); fn(); };

  const onArrows = (e: KeyboardEvent<HTMLElement>) => {
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button'));
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: items.length - 1 }[e.key];
    if (at < 0 || to === undefined) return;
    e.preventDefault();
    items[to]?.focus();
  };

  return (
    <section aria-label="Turn order" className={TRACKER.region}>
      {announce}
      <Card surface="single" enter className={TRACKER.card}
        onWheel={e => { if (!e.deltaX && order.current) order.current.scrollLeft += e.deltaY; }}>
        <div className={TRACKER.now}>
          <Label className="truncate leading-3.5">Round {combat.round}</Label>
          <H4 as="p" tone={mine ? 'gold' : 'parch'} className="truncate leading-4" title={nowLabel}>{nowLabel}</H4>
        </div>
        <ol ref={order} className="turn-order" onKeyDown={onArrows}>
          {turns.map(t => {
            const s = readTurn(t, tokenOf);
            const n = t.members.length;
            const current = t.id === combat.current;
            const label = [
              s.name, n > 1 && `${n} creatures`, TURN_SIDES[s.side].label, `initiative ${t.initiative}`,
              s.down > 0 && (n > 1 ? `${s.down} down` : 'down'), gm && s.concealed && 'hidden from players', current && 'acting now',
            ].filter(Boolean).join(', ');
            return (
              <li key={t.id}>
                <TurnPortrait name={s.name} src={s.portrait} side={s.side} hp={s.hp} count={s.standing || n} down={!s.standing}
                  concealed={gm && s.concealed} current={current} title={label} aria-label={label}
                  aria-haspopup="dialog" aria-expanded={openTurn === t} tabIndex={t.id === tabStop ? 0 : -1} onFocus={() => setFocusId(t.id)}
                  onClick={e => { const anchor = e.currentTarget; setOpen(o => (o?.id === t.id ? null : { id: t.id, anchor })); }} />
              </li>
            );
          })}
        </ol>
        <Row gap="xs" className="shrink-0">
          {gm && (
            <>
              <Button size="sm" icon className={TRACKER.icon} title="Previous turn" aria-label="Previous turn" onClick={() => live.prevTurn()}><ChevronLeft size="sm" /></Button>
              <Button variant="primary" size="sm" title="Next turn" aria-label="Next turn" onClick={() => live.nextTurn()}>
                <span className="hidden @4xl:inline">Next turn</span><ChevronRight size="sm" />
              </Button>
              <Button variant="ghost" size="sm" icon className={TRACKER.icon} title="Combat options" aria-label="Combat options" aria-haspopup="dialog" aria-expanded={!!menu}
                onClick={e => { const el = e.currentTarget; setMenu(m => (m ? null : el)); }}><Settings2 size="sm" /></Button>
            </>
          )}
          <Button variant="ghost" size="sm" icon className={TRACKER.icon} title="Hide the turn order" aria-label="Hide the turn order" aria-expanded onClick={onToggle}><ChevronUp size="sm" /></Button>
        </Row>
      </Card>

      {menu && (
        <Popover anchor={menu} below={order.current} label="Combat options" width="sm" onClose={() => setMenu(null)}>
          <Column gap="xs">
            {selectedTokens.length > 0 && <Button size="sm" block onClick={act(() => roll(selectedTokens))}>Roll for {selectedTokens.length} selected</Button>}
            {waiting.length > 0
              ? <Button size="sm" block onClick={act(() => roll(waiting))}>Add {waiting.length} not in the fight</Button>
              : <Button size="sm" block onClick={act(() => roll(scene?.tokens ?? []))}>Roll again for everyone</Button>}
            {fallen.length > 0 && <Button size="sm" block onClick={act(() => live.removeFromCombat(fallen))}>Remove {fallen.length} at 0 HP</Button>}
            <Button variant="danger" size="sm" block onClick={act(() => {
              void confirmDialog({ title: 'End combat?', message: 'The turn order and round count are cleared. Tokens stay on the map.', confirmLabel: 'End combat', tone: 'danger' })
                .then(ok => { if (ok) live.endCombat(); });
            })}>End combat</Button>
          </Column>
        </Popover>
      )}
      {open && openTurn && (
        <Popover key={open.id} anchor={open.anchor} below={order.current} label={turnName(openTurn)} onClose={() => setOpen(null)}>
          <TurnDetails gm={gm} turn={openTurn} tokenOf={tokenOf} first={turns[0] === openTurn} last={turns[turns.length - 1] === openTurn} onClose={() => { open.anchor.focus(); setOpen(null); }} />
        </Popover>
      )}
    </section>
  );
}

/** Who acts in a turn, with what the viewer may see of each, and the GM's edits. */
function TurnDetails({ gm, turn, tokenOf, first, last, onClose }: {
  gm: boolean; turn: CombatTurn; tokenOf: (id: string) => Token | undefined; first: boolean; last: boolean; onClose: () => void;
}) {
  const conditions = useStore(s => s.refs?.conditions);
  const s = readTurn(turn, tokenOf);
  const Side = TURN_SIDES[s.side].icon;
  const many = turn.members.length > 1;
  return (
    <>
      <Row>
        <H4 as="h2" className="min-w-0 flex-1 truncate">{s.name}{many && ` ×${turn.members.length}`}</H4>
        <Caption as="span" className="inline-flex items-center gap-1"><Side size="sm" /> {TURN_SIDES[s.side].label}</Caption>
        <Button variant="ghost" size="sm" icon title="Close" aria-label="Close" onClick={onClose}><X size="sm" /></Button>
      </Row>
      <Row className="mt-2">
        <Label as="span" className="flex-1">Initiative</Label>
        {gm ? (
          <>
            <Button size="sm" icon title="Act earlier" aria-label="Act earlier" disabled={first} onClick={() => live.moveTurn(turn.id, -1)}><ArrowLeft size="sm" /></Button>
            <InitiativeInput key={turn.initiative} turn={turn} />
            <Button size="sm" icon title="Act later" aria-label="Act later" disabled={last} onClick={() => live.moveTurn(turn.id, 1)}><ArrowRight size="sm" /></Button>
          </>
        ) : <P as="span" tone="gold" numeric>{turn.initiative}</P>}
      </Row>
      <CardDivider />
      <ul className="space-y-1">
        {turn.members.map((m, i) => {
          const t = tokenOf(m.tokenId);
          const who = many ? `${m.name} ${i + 1}` : m.name;
          const active = t?.conditions.flatMap(id => conditions?.find(c => c.id === id)?.name ?? []) ?? [];
          return (
            <li key={m.tokenId}>
              <Row gap="xs">
                {many && <Caption as="span" numeric className="w-5 shrink-0">{i + 1}</Caption>}
                <P as="span" tone="parch" className="min-w-0 flex-1 truncate">{m.name}</P>
                {t && isDown(t) && <Chip tone="enemy"><Skull size="sm" /> Down</Chip>}
                {gm && t && (t.hidden || t.layer === 'secret') && <Chip tone="muted"><EyeOff size="sm" /> Hidden</Chip>}
                {t
                  ? <Button variant="ghost" size="sm" icon title="Show on the map" aria-label={`Show ${who} on the map`} onClick={() => bus.emit('token:focus', t.id)}><Crosshair size="sm" /></Button>
                  : <Caption as="span">Not on this map</Caption>}
                {gm && many && <Button variant="ghost" size="sm" icon title="Give it its own turn" aria-label={`Give ${who} its own turn`} onClick={() => live.splitFromTurn(m.tokenId, true)}><Split size="sm" /></Button>}
                {gm && !turn.key && t && bundleKey(t) && <Button variant="ghost" size="sm" icon title="Act with others of its type" aria-label={`Make ${who} act with others of its type`} onClick={() => live.splitFromTurn(m.tokenId, false)}><Undo2 size="sm" /></Button>}
                {gm && <Button variant="ghost" size="sm" icon title="Remove from the fight" aria-label={`Remove ${who} from the fight`} onClick={() => live.removeFromCombat([m.tokenId])}><X size="sm" /></Button>}
              </Row>
              {t && t.hp !== null && <ProgressBar value={t.hp} max={t.maxHp ?? t.hp} tone="enemy" width="full" caption={`${t.hp} / ${t.maxHp ?? t.hp} HP`} />}
              {active.length > 0 && <Caption className="mt-0.5">{active.join(', ')}</Caption>}
            </li>
          );
        })}
      </ul>
      {gm && many && (
        <>
          <CardDivider />
          <Row justify="end"><Button variant="danger" size="sm" onClick={() => live.removeFromCombat(turn.members.map(m => m.tokenId))}>Remove all {turn.members.length}</Button></Row>
        </>
      )}
    </>
  );
}

/** Sent when the field is left or Enter is pressed, so the order does not jump while typing. */
function InitiativeInput({ turn }: { turn: CombatTurn }) {
  const [text, setText] = useState(String(turn.initiative));
  const send = () => {
    const n = Number(text);
    if (text.trim() === '' || !Number.isFinite(n)) return setText(String(turn.initiative));
    if (n !== turn.initiative) live.setInitiative(turn.id, n);
  };
  return <Input type="number" numeric align="center" width="14" size="sm" aria-label="Initiative" value={text}
    onChange={e => setText(e.target.value)} onBlur={send} onKeyDown={e => { if (e.key === 'Enter') send(); }} />;
}
