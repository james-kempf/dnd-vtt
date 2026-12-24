import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from './icons';
import { cx } from './cx';
import { INPUT_WIDTH } from './Input';

// `input`, `dropdown*` are the token classes in index.css. The list is portalled to <body> with fixed
// position, so a scrolling or overflow-hidden parent cannot clip it.
const DROPDOWN = {
  trigger: 'input dropdown',
  sizer: 'dropdown-sizer',
  sizerItem: 'dropdown-sizer-item',
  placeholder: 'text-muted',
  chevron: 'dropdown-chevron',
  list: 'dropdown-list',
  option: 'dropdown-option',
  check: 'dropdown-check',
} as const;

const GAP = 4;
const MAX_HEIGHT = 256;
const TYPEAHEAD_MS = 500;

interface DropdownOption<T extends string | number> { value: T; label: string; disabled?: boolean }

interface DropdownProps<T extends string | number> {
  options: readonly DropdownOption<T>[];
  /** A value not among the options shows the placeholder. */
  value: T | undefined;
  onChange: (value: T) => void;
  placeholder?: string;
  disabled?: boolean;
  /** As on Input. Without it the trigger is as wide as its longest option. */
  width?: keyof typeof INPUT_WIDTH;
  /** For long lists: typing filters the options to those containing the text (Backspace edits it, Escape clears it)
   *  instead of jumping to the first label that starts with it. */
  searchable?: boolean;
  /** Accessible name, for a dropdown outside a Field. */
  label?: string;
  /** These three are set by Field: its label names the trigger, and its error describes it. */
  id?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

/**
 * Select-only dropdown. Focus stays on the trigger; the active option is highlighted.
 * Closed: Enter, Space, ArrowUp/Down, Home/End open; typing jumps to a matching option.
 * Open: arrows and Home/End move, Enter or Space chooses, Escape or Tab closes, typing jumps.
 * A press outside closes it.
 */
export function Dropdown<T extends string | number>({
  options: allOptions, value, onChange, placeholder = 'Choose…', disabled = false, width, searchable = false, label, id, 'aria-invalid': invalid, 'aria-describedby': describedBy,
}: DropdownProps<T>) {
  const listId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<CSSProperties>({});
  const typed = useRef({ text: '', at: 0 });
  const [query, setQuery] = useState('');

  // The options shown: all of them, or those containing the search text. Index logic below works on these.
  const needle = query.trim().toLowerCase();
  const options = searchable && needle ? allOptions.filter(o => o.label.toLowerCase().includes(needle)) : allOptions;
  const selectedIndex = options.findIndex(o => o.value === value);
  const selected = allOptions.find(o => o.value === value);
  const optionId = (i: number) => `${listId}-${i}`;

  const enabled = (i: number) => i >= 0 && i < options.length && !options[i].disabled;
  // Next enabled index from `from` in `step` direction; stays put at the ends.
  const step = (from: number, dir: 1 | -1) => {
    for (let i = from + dir; i >= 0 && i < options.length; i += dir) if (enabled(i)) return i;
    return from;
  };
  const first = () => step(-1, 1);
  const last = () => { const i = step(options.length, -1); return i < options.length ? i : -1; };

  const show = (index: number) => {
    if (disabled) return;
    setActive(index);
    setOpen(true);
  };
  const close = () => { setOpen(false); setQuery(''); };
  const choose = (i: number) => {
    if (!enabled(i)) return;
    if (options[i].value !== value) onChange(options[i].value);
    close();
    triggerRef.current?.focus();
  };

  // Typeahead: letters typed in quick succession build a prefix. Repeating one letter cycles its matches.
  const typeahead = (key: string, from: number) => {
    const now = Date.now();
    const t = typed.current;
    t.text = now - t.at > TYPEAHEAD_MS ? key : t.text + key;
    t.at = now;
    const prefix = t.text.split('').every(c => c === t.text[0]) ? t.text[0] : t.text;
    const start = prefix.length === 1 ? from + 1 : Math.max(from, 0);
    for (let n = 0; n < options.length; n++) {
      const i = (start + n) % options.length;
      if (enabled(i) && options[i].label.toLowerCase().startsWith(prefix.toLowerCase())) return i;
    }
    return -1;
  };

  // Searchable: a typed character joins the search text and the first match becomes active.
  const search = (text: string) => {
    setQuery(text);
    setActive(allOptions.findIndex(o => !o.disabled && o.label.toLowerCase().includes(text.trim().toLowerCase())) >= 0 ? 0 : -1);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const typing = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
    // In a search a space is text; elsewhere it opens and chooses.
    const printable = typing && (e.key !== ' ' || (searchable && open && query !== ''));
    if (searchable && printable) { e.preventDefault(); if (!open) setOpen(true); search(query + e.key); return; }
    if (searchable && open && e.key === 'Backspace' && query) { e.preventDefault(); search(query.slice(0, -1)); return; }
    if (searchable && open && e.key === 'Escape' && query) { e.preventDefault(); e.stopPropagation(); search(''); return; }
    if (!open) {
      const opening: Record<string, () => number> = {
        ArrowDown: () => (selectedIndex >= 0 ? selectedIndex : first()),
        ArrowUp: () => (selectedIndex >= 0 ? selectedIndex : first()),
        Enter: () => (selectedIndex >= 0 ? selectedIndex : first()),
        ' ': () => (selectedIndex >= 0 ? selectedIndex : first()),
        Home: first,
        End: last,
      };
      if (opening[e.key]) { e.preventDefault(); show(opening[e.key]()); return; }
      if (printable) {
        const i = typeahead(e.key, selectedIndex);
        if (i >= 0) { e.preventDefault(); show(i); }
      }
      return;
    }
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); setActive(a => step(a, 1)); return;
      case 'ArrowUp':
        e.preventDefault();
        if (e.altKey) choose(active); else setActive(a => step(a, -1));
        return;
      case 'Home': e.preventDefault(); setActive(first()); return;
      case 'End': e.preventDefault(); setActive(last()); return;
      case 'Enter': case ' ': e.preventDefault(); choose(active); return;
      // Stop Escape here so an enclosing Dialog does not close too.
      case 'Escape': e.preventDefault(); e.stopPropagation(); close(); return;
      case 'Tab': close(); return;
    }
    if (printable) {
      const i = typeahead(e.key, active);
      if (i >= 0) { e.preventDefault(); setActive(i); }
    }
  };

  // Place the list under the trigger (or above it when there is more room there), and follow it on scroll.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      if (!r) return;
      const below = window.innerHeight - r.bottom - GAP;
      const above = r.top - GAP;
      const up = below < Math.min(MAX_HEIGHT, listRef.current?.scrollHeight ?? MAX_HEIGHT) && above > below;
      setPos({
        left: r.left, minWidth: r.width,
        maxHeight: Math.min(MAX_HEIGHT, up ? above : below),
        ...(up ? { bottom: window.innerHeight - r.top + GAP } : { top: r.bottom + GAP }),
      });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!triggerRef.current?.contains(t) && !listRef.current?.contains(t)) close();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  useEffect(() => {
    if (open && active >= 0) document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  // A disabled dropdown cannot stay open.
  useEffect(() => { if (disabled) close(); }, [disabled]);

  return (
    <>
      <button ref={triggerRef} id={id} type="button" role="combobox" aria-label={label} aria-invalid={invalid} aria-describedby={describedBy} aria-expanded={open}
        aria-controls={open ? listId : undefined} aria-activedescendant={open && options[active] ? optionId(active) : undefined}
        data-combobox data-open={open || undefined} disabled={disabled}
        className={cx(DROPDOWN.trigger, width && INPUT_WIDTH[width])}
        onClick={() => (open ? close() : show(selectedIndex >= 0 ? selectedIndex : first()))}
        onKeyDown={onKeyDown}
        // Space activates a button on key up; the key down already handled it.
        onKeyUp={e => { if (e.key === ' ') e.preventDefault(); }}>
        {/* Every label sits in one grid cell, so the trigger is as wide as its longest option, like a native select. */}
        <span className={DROPDOWN.sizer}>
          {allOptions.map((o, i) => <span key={i} className={DROPDOWN.sizerItem}>{o.label}</span>)}
          <span className={DROPDOWN.sizerItem}>{placeholder}</span>
          <span className={cx(DROPDOWN.sizerItem, 'visible', !selected && DROPDOWN.placeholder)}>{selected?.label ?? placeholder}</span>
        </span>
        <ChevronDown size="sm" className={DROPDOWN.chevron} />
      </button>
      {open && createPortal(<>
        {/* The filter row is not an option, so it is spoken from here, with the match it made active. */}
        {searchable && (
          <span role="status" className="sr-only top-0">{query && `Filter: ${query}. ${options[0]?.label ?? 'No matches'}`}</span>
        )}
        <ul ref={listRef} id={listId} role="listbox" aria-label={label ?? triggerRef.current?.labels[0]?.textContent ?? undefined}
          tabIndex={-1} className={DROPDOWN.list} style={pos}
          // Keep focus on the trigger when an option is pressed.
          onMouseDown={e => e.preventDefault()}>
          {searchable && (
            <li aria-hidden data-disabled className={DROPDOWN.option}>
              {query ? `Filter: ${query}${options.length ? '' : ' (no matches)'}` : 'Type to filter'}
            </li>
          )}
          {options.map((o, i) => (
            <li key={i} id={optionId(i)} role="option" aria-selected={i === selectedIndex} aria-disabled={o.disabled}
              data-active={i === active || undefined} data-selected={i === selectedIndex || undefined} data-disabled={o.disabled || undefined} className={DROPDOWN.option}
              onMouseMove={() => { if (enabled(i) && i !== active) setActive(i); }} onClick={() => choose(i)}>
              <Check size="sm" className={DROPDOWN.check} />
              {o.label}
            </li>
          ))}
        </ul>
      </>,
        document.body,
      )}
    </>
  );
}
