// Open, close and focus behaviour shared by the bottom-left floating menus (dice, settings). The store holds
// which one is open, so opening one closes the other and their panels never overlap.
import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { useStore } from '../lib/store';

type MenuId = 'dice' | 'settings';

/** `focusSelector` picks the element inside the panel that takes focus when it opens. */
export function useFloatingMenu(menu: MenuId, focusSelector: string) {
  const open = useStore(s => s.floatMenu === menu);
  const setFloatMenu = useStore(s => s.setFloatMenu);
  const panelId = useId();
  const fabRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // Set by a pointerdown anywhere in the React tree below the menu, portals included (a Dropdown's list
  // renders into document.body), so the document listener can tell an inside press from an outside one.
  const pressedInside = useRef(false);

  useEffect(() => {
    if (!open) return;
    pressedInside.current = false; // a press on the ring while closed must not count for the next outside press
    panelRef.current?.querySelector<HTMLElement>(focusSelector)?.focus({ preventScroll: true });
    const onDown = () => {
      // Only close if this menu is still the open one; a press on the other ring already switched it.
      if (!pressedInside.current && useStore.getState().floatMenu === menu) setFloatMenu(null);
      pressedInside.current = false;
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open, menu, focusSelector, setFloatMenu]);

  const onKeyDown = (e: KeyboardEvent) => {
    // A Dropdown stops its own Escape, so an open list closes first.
    if (e.key === 'Escape' && open) {
      e.stopPropagation();
      setFloatMenu(null);
      fabRef.current?.focus();
    }
  };

  return {
    open, panelId, fabRef, panelRef,
    dockProps: { onPointerDown: () => { pressedInside.current = true; }, onKeyDown },
    fabProps: {
      'aria-haspopup': 'dialog' as const,
      'aria-expanded': open,
      'aria-controls': open ? panelId : undefined,
      onClick: () => setFloatMenu(open ? null : menu),
    },
  };
}
