import { useLayoutEffect, useRef, useState } from 'react';

/** True while the element is at least `px` wide. Read before paint so the first frame uses the right layout. */
export function useWiderThan(px: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWide(el.clientWidth >= px);
    const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width >= px));
    ro.observe(el);
    return () => ro.disconnect();
  }, [px]);
  return [ref, wide] as const;
}
