// The roll moment: the server's dice tumble across the screen in 3D and land on the rolled values, then the
// total shows. Reduced-motion users see the dice already at rest. Rolls with no 3D dice (d3, flat numbers) or a
// browser without WebGL get the flat card instead. The overlay never takes clicks.
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { playDiceClatter } from '../lib/audio';
import type { ChatEntry } from '../../../shared/types';
import type { DiceStage } from '../dice3d/view';
import { isDiceTheme } from '../dice3d/themes';
import { Label, Text } from '../ui';

interface Shown { entry: ChatEntry; mode: '3d' | 'card'; settled: boolean }

// One gilt scroll, drawn for the top-left corner; CSS mirrors it into the other three.
function Flourish({ corner }: { corner: 'tl' | 'tr' | 'bl' | 'br' }) {
  return (
    <svg className={`roll-plaque-corner ${corner}`} viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M3 16V7a4 4 0 0 1 4-4h9" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M7.5 3.5c0 2.4 1.4 4 3.8 4M3.5 7.5c2.4 0 4 1.4 4 3.8" strokeWidth="1" strokeLinecap="round" />
      <circle cx="7" cy="7" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="18.5" cy="3" r="1" fill="currentColor" stroke="none" />
      <circle cx="3" cy="18.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** The total, framed as a gilded plaque: a crit gilds it brighter, a fumble stains it with wax. */
function RollPlaque({ entry, size }: { entry: ChatEntry; size: 'lg' | 'md' }) {
  const tone = entry.crit ? 'crit' : entry.fumble ? 'fumble' : 'plain';
  return (
    <div className="roll-plaque" data-tone={tone} data-size={size}>
      <Flourish corner="tl" /><Flourish corner="tr" /><Flourish corner="bl" /><Flourish corner="br" />
      {tone !== 'plain' && <Label as="span" className="roll-plaque-omen">{tone === 'crit' ? 'Critical' : 'Fumble'}</Label>}
      <span className="roll-plaque-total stat-num">{entry.total}</span>
      <svg className="roll-plaque-rule" viewBox="0 0 120 10" preserveAspectRatio="none" fill="none" stroke="currentColor">
        <path d="M2 5h46M72 5h46" strokeWidth="1" />
        <path d="M60 1l4 4-4 4-4-4z" fill="currentColor" stroke="none" />
        <circle cx="51" cy="5" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="69" cy="5" r="1.2" fill="currentColor" stroke="none" />
      </svg>
      <Text font="display" size="sm" tone="parch" center className="roll-plaque-label">{entry.label || entry.expression}</Text>
    </div>
  );
}

export default function DiceOverlay() {
  const last = useStore(s => s.lastRoll);
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<DiceStage | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [key, setKey] = useState(0);

  // the WebGL context, textures and geometry live as long as the overlay
  useEffect(() => () => { stage.current?.dispose(); stage.current = null; }, []);

  useEffect(() => {
    if (!last) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // a new roll replaces the one on screen
    stage.current?.stop();
    setShown(null);
    setKey(k => k + 1);

    const card = (): void => {
      if (cancelled) return;
      stage.current?.stop();
      playDiceClatter(Math.min(6, Math.max(2, (last.expression ?? '').split('d').length)));
      setShown({ entry: last, mode: 'card', settled: true });
      timer = setTimeout(() => setShown(null), 2400);
    };

    const throw3d = async (): Promise<void> => {
      if (!last.dice || !host.current) return card();
      // three.js and cannon-es load on the first roll, not with the app
      const [{ DiceStage, MAX_BODIES }, { planBodies }] = await Promise.all([import('../dice3d/view'), import('../dice3d/model')]);
      if (cancelled) return;
      const bodies = planBodies(last.dice, MAX_BODIES);
      if (bodies.length === 0 || !host.current) return card();
      stage.current ??= new DiceStage(host.current);
      setShown({ entry: last, mode: '3d', settled: false });
      await stage.current.play({
        bodies,
        seed: last.id,
        reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        theme: isDiceTheme(last.diceTheme) ? last.diceTheme : useStore.getState().diceTheme,
        onSettle: () => { if (!cancelled) setShown(s => (s?.entry === last ? { ...s, settled: true } : s)); },
        onDone: () => { if (!cancelled) setShown(s => (s?.entry === last ? null : s)); },
      });
    };
    throw3d().catch(card);

    return () => { cancelled = true; clearTimeout(timer); };
  }, [last]);

  return (
    <div className="pointer-events-none fixed inset-0 z-40" aria-hidden="true">
      <div ref={host} className="absolute inset-0" />
      {shown?.mode === 'card' && (
        <div key={key} className="absolute inset-0 grid place-items-center">
          <div className="die-anim"><RollPlaque entry={shown.entry} size="lg" /></div>
        </div>
      )}
      {shown?.mode === '3d' && shown.settled && (
        <div key={key} className="enter absolute inset-x-0 bottom-[12%] grid place-items-center">
          <RollPlaque entry={shown.entry} size="md" />
        </div>
      )}
    </div>
  );
}
