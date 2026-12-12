// The roll moment: a die tumbles in the middle of the screen, then settles on the total.
// Reduced-motion users get the same result without the tumble.
import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import type { ChatEntry } from '../../../shared/types';
import { Column } from '../ui';

export default function DiceOverlay() {
  const last = useStore(s => s.lastRoll);
  const [shown, setShown] = useState<ChatEntry | null>(null);
  const [key, setKey] = useState(0);

  useEffect(() => {
    if (!last) return;
    setShown(last);
    setKey(k => k + 1);
    const t = setTimeout(() => setShown(null), 2400);
    return () => clearTimeout(t);
  }, [last]);

  if (!shown) return null;
  const tone = shown.crit ? 'text-gold border-gold' : shown.fumble ? 'text-[#f0a197] border-enemy' : 'text-parch border-gold-deep';
  return (
    <div key={key} className="pointer-events-none fixed inset-0 z-40 grid place-items-center" aria-hidden="true">
      <Column align="center" gap="md">
        <div className={`die-anim w-28 h-28 rounded-2xl border-2 bg-[#15120e] grid place-items-center shadow-[0_20px_60px_-20px_rgba(0,0,0,.9)] ${tone}`}>
          <span className="font-display text-4xl stat-num">{shown.total}</span>
        </div>
        <p className="text-sm text-parch/90 bg-black/50 rounded-full px-3 py-1">{shown.label || shown.expression}</p>
      </Column>
    </div>
  );
}
