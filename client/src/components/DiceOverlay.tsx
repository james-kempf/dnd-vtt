// The roll moment: the server's dice tumble across the screen in 3D and land on the rolled values, then the
// total shows. Reduced-motion users see the dice already at rest. Rolls with no 3D dice (d3, flat numbers) or a
// browser without WebGL get the flat card instead. The overlay never takes clicks.
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { playDiceClatter } from '../lib/audio';
import type { ChatEntry } from '../../../shared/types';
import type { DiceStage } from '../dice3d/view';
import { Column } from '../ui';

interface Shown { entry: ChatEntry; mode: '3d' | 'card'; settled: boolean }

const toneOf = (e: ChatEntry): string =>
  e.crit ? 'text-gold border-gold' : e.fumble ? 'text-[#f0a197] border-enemy' : 'text-parch border-gold-deep';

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
        theme: useStore.getState().diceTheme,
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
          <Column align="center" gap="md">
            <div className={`die-anim w-28 h-28 rounded-2xl border-2 bg-[#15120e] grid place-items-center shadow-[0_20px_60px_-20px_rgba(0,0,0,.9)] ${toneOf(shown.entry)}`}>
              <span className="font-display text-4xl stat-num">{shown.entry.total}</span>
            </div>
            <p className="text-sm text-parch/90 bg-black/50 rounded-full px-3 py-1">{shown.entry.label || shown.entry.expression}</p>
          </Column>
        </div>
      )}
      {shown?.mode === '3d' && shown.settled && (
        <div key={key} className="enter absolute inset-x-0 bottom-[12%] grid place-items-center">
          <Column align="center" gap="sm">
            <div className={`min-w-20 h-20 px-3 rounded-2xl border-2 bg-[#15120e]/90 grid place-items-center shadow-[0_20px_60px_-20px_rgba(0,0,0,.9)] ${toneOf(shown.entry)}`}>
              <span className="font-display text-4xl stat-num">{shown.entry.total}</span>
            </div>
            <p className="text-sm text-parch/90 bg-black/50 rounded-full px-3 py-1">{shown.entry.label || shown.entry.expression}</p>
          </Column>
        </div>
      )}
    </div>
  );
}
