// The roll moment: the server's dice tumble across the screen in 3D and land on the rolled values, then the
// total shows. Reduced-motion users see the dice already at rest. Rolls with no 3D dice (d3, flat numbers) or a
// browser without WebGL get the flat card instead. The overlay never takes clicks.
// Up to three rolls play at once (the store's rollLanes); later rolls wait in its rollQueue (FIFO) and take the first
// lane that frees up. The store owns both, so filling a lane and dequeuing its roll happen in one update.
// Every lane throws across the whole screen on its own full-screen stage, stacked as transparent canvases: each keeps
// its own simulation (dice of different rolls never collide) and its roller's theme. The totals form one column at
// the bottom middle: the newest at the bottom, older ones pushed up, each leaving when its roll ends.
// The log holds a roll's entry back (the store's heldRolls) until its dice settle here, so it cannot give the result away.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { playDiceClatter } from '../lib/audio';
import type { ChatEntry } from '../../../shared/types';
import type { DiceStage } from '../dice3d/view';
import { isDiceTheme } from '../dice3d/themes';
import { Card, Column, H2, H4, Label } from '../ui';

/** A lane whose roll has not ended after this long is stuck (assets that never load, a dead canvas) and is freed. The
 *  longest throw takes 8 s to settle and under 3 s to leave. */
const LANE_TIMEOUT_MS = 20_000;

interface Shown { entry: ChatEntry; mode: '3d' | 'card'; settled: boolean }
/** A total on screen, tagged with the lane whose roll it belongs to. */
interface Card extends Shown { slot: number }

// Width bounds for a roll card: wide enough that a short total does not look like a chip, capped on narrow screens.
const ROLL_CARD = 'text-center min-w-36 max-w-[min(20rem,86vw)] [overflow-wrap:anywhere]';

/** The total on the framed (double-border) card: a crit reads in gold, a fumble in danger red. */
function RollCard({ entry }: { entry: ChatEntry }) {
  const tone = entry.crit ? 'gold' : entry.fumble ? 'danger' : 'parch';
  return (
    <Card column gap="xs" className={ROLL_CARD}>
      {(entry.crit || entry.fumble) && <Label tone={tone}>{entry.crit ? 'Critical' : 'Fumble'}</Label>}
      <H2 as="p" numeric tone={tone}>{entry.total}</H2>
      <H4 as="p">{entry.label || entry.expression}</H4>
    </Card>
  );
}

/**
 * One lane of the overlay: throws its roll on its own full-screen stage, reports its total through onShow while it
 * is on screen, then hands the lane back through onDone.
 */
function DiceLane({ slot, entry, onShow, onDone }: {
  slot: number;
  entry: ChatEntry | null;
  onShow: (slot: number, shown: Shown | null) => void;
  onDone: (slot: number, entry: ChatEntry) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<DiceStage | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const reveal = useStore(s => s.revealRoll);
  const done = useRef(onDone);
  done.current = onDone;

  // a 3D roll's total shows once its dice settle; a card roll's at once
  const visible = shown && (shown.mode === 'card' || shown.settled) ? shown : null;
  useEffect(() => { onShow(slot, visible); }, [visible, slot, onShow]);

  // the WebGL context, textures and geometry live as long as the lane
  useEffect(() => () => { stage.current?.dispose(); stage.current = null; }, []);

  useEffect(() => {
    if (!entry) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (): void => {
      if (cancelled) return;
      setShown(null);
      done.current(slot, entry);
    };
    // animation frames stop while the tab is hidden, so the time only runs while it shows
    let guard: ReturnType<typeof setTimeout> | undefined;
    const watch = (): void => {
      clearTimeout(guard);
      if (!document.hidden) guard = setTimeout(finish, LANE_TIMEOUT_MS);
    };
    watch();
    document.addEventListener('visibilitychange', watch);

    const card = (): void => {
      if (cancelled) return;
      stage.current?.stop();
      playDiceClatter(Math.min(6, Math.max(2, (entry.expression ?? '').split('d').length)));
      setShown({ entry, mode: 'card', settled: true });
      reveal(entry.id);
      timer = setTimeout(finish, 2400);
    };

    const throw3d = async (): Promise<void> => {
      if (!entry.dice || !host.current) return card();
      // three.js and cannon-es load on the first roll, not with the app
      const [{ DiceStage, MAX_BODIES }, { planBodies }] = await Promise.all([import('../dice3d/view'), import('../dice3d/model')]);
      if (cancelled) return;
      const bodies = planBodies(entry.dice, MAX_BODIES);
      if (bodies.length === 0 || !host.current) return card();
      stage.current ??= new DiceStage(host.current);
      setShown({ entry, mode: '3d', settled: false });
      await stage.current.play({
        bodies,
        seed: entry.id,
        reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        theme: isDiceTheme(entry.diceTheme) ? entry.diceTheme : useStore.getState().diceTheme,
        onSettle: () => {
          if (cancelled) return;
          setShown(s => (s?.entry === entry ? { ...s, settled: true } : s));
          reveal(entry.id);
        },
        onDone: finish,
      });
    };
    throw3d().catch(card);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearTimeout(guard);
      document.removeEventListener('visibilitychange', watch);
      stage.current?.cancel();
      setShown(null);
    };
  }, [entry, slot, reveal]);

  return <div ref={host} className="absolute inset-0" />;
}

export default function DiceOverlay() {
  const lanes = useStore(s => s.rollLanes);
  const release = useStore(s => s.releaseLane);
  const setDiceOverlay = useStore(s => s.setDiceOverlay);
  const revealAll = useStore(s => s.revealAllRolls);
  // oldest first, so the column (anchored at the bottom) grows upward
  const [cards, setCards] = useState<Card[]>([]);

  const show = useCallback((slot: number, shown: Shown | null): void => setCards(cs => {
    const i = cs.findIndex(c => c.slot === slot);
    if (!shown) return i < 0 ? cs : cs.filter((_, j) => j !== i);
    // the same roll updating keeps its place; a new roll in this lane joins at the bottom
    if (i >= 0 && cs[i].entry === shown.entry) return cs.map((c, j) => (j === i ? { ...shown, slot } : c));
    return [...cs.filter(c => c.slot !== slot), { ...shown, slot }];
  }), []);

  useEffect(() => {
    setDiceOverlay(true);
    const onVisibility = (): void => { if (document.hidden) revealAll(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => { document.removeEventListener('visibilitychange', onVisibility); setDiceOverlay(false); };
  }, [setDiceOverlay, revealAll]);

  return (
    <div className="pointer-events-none fixed inset-0 z-40">
      {lanes.map((entry, slot) => <DiceLane key={slot} slot={slot} entry={entry} onShow={show} onDone={release} />)}
      <Column align="center" gap="md" className="absolute inset-x-0 bottom-[12%]">
        {cards.map(c => (c.mode === 'card'
          ? <div key={c.entry.id} className="die-anim"><RollCard entry={c.entry} /></div>
          : <div key={c.entry.id} className="enter"><RollCard entry={c.entry} /></div>))}
      </Column>
    </div>
  );
}
