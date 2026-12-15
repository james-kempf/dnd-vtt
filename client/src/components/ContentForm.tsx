// Form generated from a content schema (shared/content.ts): one control per field kind, repeatable sub-record
// editors for lists (features, traits, actions, spell picks), a uses editor, and inline errors keyed by field path.
// The value is the raw form state; validateContent turns it into the stored shape.
import { useId, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, Plus, Trash2, X } from 'lucide-react';
import { api } from '../lib/api';
import { blankRecord, blankUses, fieldOptions, isWide, type FieldDef } from '../../../shared/content';
import { ABILITIES } from '../../../shared/rules';
import type { RefData } from '../../../shared/types';
import {
  Box, Button, Card, Checkbox, Chip, Column, Dropdown, Field, FieldAndAction, Grid, GridItem, ImageUpload, Input, Label,
  Row, Segmented, Text, Textarea,
} from '../ui';

type Rec = Record<string, unknown>;
type Errors = Record<string, string>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
/** True when any error sits at or below `path`. */
const errorsUnder = (errors: Errors, path: string) => Object.keys(errors).some(k => k === path || k.startsWith(`${path}.`));

/** The fields of one record, two columns where the form is wide enough (the caller sets `@container`).
 *  `readOnly` (SRD entries, shown in a disabled fieldset) opens every list item, as their toggles are disabled. */
export function SchemaFields({ fields, value, onChange, errors, path, refs, readOnly }: {
  fields: FieldDef[]; value: Rec; onChange: (next: Rec) => void; errors: Errors; path: string; refs: RefData | null; readOnly?: boolean;
}) {
  const set = (key: string, v: unknown) => {
    const next = { ...value };
    if (v === undefined) delete next[key]; else next[key] = v;
    onChange(next);
  };
  return (
    <Grid columns={{ xs: 1, '@md': 2 }} gap="md" align="start">
      {fields.filter(f => !f.hidden).map(f => {
        const p = path ? `${path}.${f.key}` : f.key;
        return (
          <GridItem key={f.key} colSpan={isWide(f) ? { xs: 1, '@md': 2 } : 1}>
            <FieldControl field={f} value={value[f.key]} record={value} onChange={v => set(f.key, v)} errors={errors} path={p} refs={refs} readOnly={readOnly} />
          </GridItem>
        );
      })}
    </Grid>
  );
}

function ErrorText({ id, children }: { id?: string; children: ReactNode }) {
  return <Text id={id} size="xs" tone="enemy">{children}</Text>;
}

/** A labelled single control with its help text, or its error in place of the help. */
function Labelled({ f, error, children }: { f: FieldDef; error?: string; children: (a11y: { 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode }) {
  const errorId = useId();
  return (
    <Column gap="xs">
      <Field label={f.required ? `${f.label} *` : f.label} hint={error ? undefined : f.help}>
        {children(error ? { 'aria-invalid': true, 'aria-describedby': errorId } : {})}
      </Field>
      {error && <ErrorText id={errorId}>{error}</ErrorText>}
    </Column>
  );
}

/** A captioned group of controls (chips, a table, sub-records), with its help and error below. */
function Grouped({ f, error, children, action }: { f: FieldDef; error?: string; children: ReactNode; action?: ReactNode }) {
  const captionId = useId();
  return (
    <Column as="fieldset" gap="sm" aria-labelledby={captionId} className="min-w-0">
      <Row justify="space-between" align="center" gap="sm">
        <Label id={captionId}>{f.required ? `${f.label} *` : f.label}</Label>
        {action}
      </Row>
      {f.help && <Text size="xs" tone="muted">{f.help}</Text>}
      {children}
      {error && <ErrorText>{error}</ErrorText>}
    </Column>
  );
}

function FieldControl({ field: f, value, record, onChange, errors, path, refs, readOnly }: {
  field: FieldDef; value: unknown; record: Rec; onChange: (v: unknown) => void; errors: Errors; path: string; refs: RefData | null; readOnly?: boolean;
}) {
  const error = errors[path];
  const numberValue = (v: unknown) => (typeof v === 'number' || typeof v === 'string' ? v : '');
  switch (f.kind) {
    case 'text':
      return (
        <Labelled f={f} error={error}>{a => (
          <Input width="full" value={typeof value === 'string' ? value : value == null ? '' : String(value)} maxLength={f.maxLength}
            placeholder={f.placeholder} onChange={e => onChange(e.target.value)} {...a} />
        )}</Labelled>
      );
    case 'longtext':
      return (
        <Labelled f={f} error={error}>{a => (
          <Textarea rows={4} value={typeof value === 'string' ? value : ''} maxLength={f.maxLength} placeholder={f.placeholder}
            onChange={e => onChange(e.target.value)} {...a} />
        )}</Labelled>
      );
    case 'number':
      return (
        <Labelled f={f} error={error}>{a => (
          <Input type="number" numeric width="full" inputMode={f.integer === false ? 'decimal' : 'numeric'} step={f.integer === false ? 'any' : 1}
            min={f.min} max={f.max} value={numberValue(value)} placeholder={f.placeholder}
            onChange={e => onChange(e.target.value === '' ? undefined : Number(e.target.value))} {...a} />
        )}</Labelled>
      );
    case 'select': {
      const list = fieldOptions(f, refs, record) ?? [];
      const current = value === undefined || value === null ? '' : String(value);
      // A stored value that is no longer offered (a deleted class) stays visible so it can be changed.
      const extra = current && !list.some(o => o.value === current) ? [{ value: current, label: `${current} (missing)` }] : [];
      const none = f.optional || f.nullable ? [{ value: '', label: 'None' }] : [];
      return (
        <Labelled f={f} error={error}>{a => (
          <Dropdown width="full" value={current} placeholder={`Choose ${f.label.toLowerCase()}…`}
            options={[...none, ...list, ...extra]} aria-describedby={a['aria-describedby']}
            onChange={v => onChange(v === '' ? (f.nullable ? null : undefined) : f.numeric ? Number(v) : v)} />
        )}</Labelled>
      );
    }
    case 'multiselect': {
      const list = fieldOptions(f, refs, record) ?? [];
      const chosen = (Array.isArray(value) ? value : []).map(String);
      const missing = chosen.filter(v => !list.some(o => o.value === v)).map(v => ({ value: v, label: `${v} (missing)` }));
      const toggle = (v: string) => {
        const next = chosen.includes(v) ? chosen.filter(x => x !== v) : [...chosen, v];
        onChange(f.numeric ? next.map(Number) : next);
      };
      return (
        <Grouped f={f} error={error}>
          <Row gap="xs" wrap>
            {[...list, ...missing].map(o => {
              const on = chosen.includes(o.value);
              return (
                <Chip key={o.value} as="button" type="button" size="sm" interactive tone={on ? 'selected' : 'plain'} aria-pressed={on} onClick={() => toggle(o.value)}>
                  {o.label}
                </Chip>
              );
            })}
          </Row>
        </Grouped>
      );
    }
    case 'boolean':
      return (
        <Column gap="xs">
          <Checkbox label={f.label} checked={value === true} onChange={e => onChange(e.target.checked ? true : f.optional ? undefined : false)} />
          {f.help && <Text size="xs" tone="muted">{f.help}</Text>}
          {error && <ErrorText>{error}</ErrorText>}
        </Column>
      );
    case 'tags':
      return <TagsInput f={f} value={Array.isArray(value) ? value.map(String) : []} onChange={onChange} error={error} />;
    case 'levels':
      return <LevelsInput f={f} value={Array.isArray(value) ? value : undefined} onChange={onChange} errors={errors} path={path} />;
    case 'group': {
      const present = isRec(value);
      const toggleable = f.optional || f.nullable;
      return (
        <Grouped f={f} error={error} action={toggleable && (
          <Checkbox label={present ? 'Included' : 'Add'} checked={present}
            onChange={e => onChange(e.target.checked ? blankRecord(f.fields ?? []) : f.nullable ? null : undefined)} />
        )}>
          {present && (
            <Card tone="inset" pad="3">
              <SchemaFields fields={f.fields ?? []} value={value} onChange={onChange} errors={errors} path={path} refs={refs} readOnly={readOnly} />
            </Card>
          )}
        </Grouped>
      );
    }
    case 'list':
      return <ListEditor f={f} value={Array.isArray(value) ? value.filter(isRec) : []} onChange={onChange} errors={errors} path={path} refs={refs} readOnly={readOnly} />;
    case 'uses': {
      const present = isRec(value);
      return (
        <Grouped f={f} error={error} action={
          <Checkbox label={present ? 'Included' : 'Add'} checked={present} onChange={e => onChange(e.target.checked ? blankUses() : undefined)} />
        }>
          {present && <UsesEditor value={value} onChange={onChange} errors={errors} path={path} />}
        </Grouped>
      );
    }
    case 'image':
      return <ImageField f={f} value={typeof value === 'string' ? value : null} onChange={onChange} error={error} />;
  }
}

function TagsInput({ f, value, onChange, error }: { f: FieldDef; value: string[]; onChange: (v: unknown) => void; error?: string }) {
  const [text, setText] = useState('');
  const inputId = useId();
  const add = () => {
    // Several at once, comma separated, unless an entry has its own commas in brackets ("thrown (20/60)").
    const parts = text.split(/,(?![^(]*\))/).map(s => s.trim()).filter(Boolean);
    if (!parts.length) return;
    onChange([...value, ...parts.filter(p => !value.includes(p))]);
    setText('');
  };
  return (
    <Grouped f={f} error={error}>
      {value.length > 0 && (
        <Row gap="xs" wrap>
          {value.map(t => (
            <Chip key={t} size="sm">
              {t}
              <button type="button" className="ml-1 text-muted hover:text-parch" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter(x => x !== t))}>
                <X size={11} aria-hidden />
              </button>
            </Chip>
          ))}
        </Row>
      )}
      <FieldAndAction>
        <Input id={inputId} width="full" value={text} placeholder={f.placeholder ?? 'Type, then Add (commas for several)'} aria-label={`Add to ${f.label}`}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
        <Button size="sm" onClick={add} disabled={!text.trim()}><Plus size={13} /> Add</Button>
      </FieldAndAction>
    </Grouped>
  );
}

const LEVEL_TRACKS = 'repeat(auto-fill, minmax(3.25rem, 1fr))';

/** One small number box per level, 1 to 20. A blank box is unlimited for uses, otherwise an error on save. */
function LevelsInput({ f, value, onChange, errors, path }: { f: FieldDef; value: unknown[] | undefined; onChange: (v: unknown) => void; errors: Errors; path: string }) {
  const cells = Array.from({ length: 20 }, (_, i) => value?.[i]);
  const set = (i: number, v: string) => {
    const next = cells.map(x => (x === null || x === undefined ? '' : x));
    next[i] = v === '' ? '' : Number(v);
    onChange(next.every(x => x === '') ? undefined : next.map(x => (x === '' && f.nullItems ? null : x)));
  };
  const fill = () => {
    const firstSet = cells.find(x => typeof x === 'number');
    if (typeof firstSet === 'number') onChange(cells.map(x => (typeof x === 'number' ? x : firstSet)));
  };
  return (
    <Grouped f={f} error={errors[path]} action={<Button size="sm" variant="ghost" onClick={fill} disabled={!cells.some(x => typeof x === 'number')}>Fill blanks</Button>}>
      <Grid tracks={LEVEL_TRACKS} gap="xs">
        {cells.map((v, i) => (
          <Column key={i} gap="none" align="center">
            <Text as="span" size="tiny" tone="muted" numeric aria-hidden>{i + 1}</Text>
            <Input type="number" numeric align="center" scale="compact" width="full" min={f.min} max={f.max}
              value={typeof v === 'number' || typeof v === 'string' ? v : ''} aria-label={`${f.label}, level ${i + 1}`}
              placeholder={f.nullItems ? '∞' : undefined} onChange={e => set(i, e.target.value)} />
          </Column>
        ))}
      </Grid>
    </Grouped>
  );
}

/** Title of one sub-record: "Level 3 · Name" for features, the name otherwise. */
function itemTitle(item: Rec, noun: string): string {
  const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : typeof item.label === 'string' && item.label.trim() ? item.label.trim() : `New ${noun}`;
  return typeof item.level === 'number' || (typeof item.level === 'string' && item.level) ? `Level ${item.level} · ${name}` : name;
}

function ListEditor({ f, value, onChange, errors, path, refs, readOnly }: {
  f: FieldDef; value: Rec[]; onChange: (v: unknown) => void; errors: Errors; path: string; refs: RefData | null; readOnly?: boolean;
}) {
  const noun = f.itemLabel ?? 'item';
  // Long lists start folded; new items and items with errors are open. Read-only lists are all open: the
  // disabled fieldset disables their toggles.
  const [open, setOpen] = useState<Set<number>>(() => new Set(readOnly || value.length <= 3 ? value.map((_, i) => i) : []));
  const listId = useId();
  const replace = (next: Rec[]) => onChange(next.length ? next : f.optional ? undefined : []);
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    [next[i], next[j]] = [next[j], next[i]];
    setOpen(o => new Set([...o].map(x => (x === i ? j : x === j ? i : x))));
    replace(next);
  };
  const remove = (i: number) => {
    setOpen(o => new Set([...o].filter(x => x !== i).map(x => (x > i ? x - 1 : x))));
    replace(value.filter((_, j) => j !== i));
  };
  const add = () => {
    const item = blankRecord(f.fields ?? []);
    // A new feature starts at the level of the one before it.
    const last = value[value.length - 1];
    if ('level' in item && last && typeof last.level === 'number') item.level = last.level;
    setOpen(o => new Set([...o, value.length]));
    onChange([...value, item]);
  };
  const atMax = f.maxItems !== undefined && value.length >= f.maxItems;
  return (
    <Grouped f={f} error={errors[path]}>
      {value.length === 0 && <Text size="sm" tone="muted">No {noun}s yet.</Text>}
      <Column as="ol" gap="sm" id={listId}>
        {value.map((item, i) => {
          const p = `${path}.${i}`;
          const bad = errorsUnder(errors, p);
          const expanded = open.has(i) || bad;
          const bodyId = `${listId}-${i}`;
          return (
            <li key={i}>
              <Card tone="inset" pad="3" column gap="3" className={bad ? 'border-wax-deep' : undefined}>
                <Row gap="xs" align="center">
                  <button type="button" className="flex flex-1 min-w-0 items-center gap-1.5 text-left text-sm text-parch hover:text-gold"
                    aria-expanded={expanded} aria-controls={bodyId}
                    onClick={() => setOpen(o => { const n = new Set(o); if (n.has(i)) n.delete(i); else n.add(i); return n; })}>
                    <ChevronRight size={14} aria-hidden className={expanded ? 'rotate-90 text-gold transition-transform' : 'text-muted transition-transform'} />
                    <span className="truncate">{itemTitle(item, noun)}</span>
                    {bad && <Text as="span" size="xs" tone="enemy">needs fixing</Text>}
                  </button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Move ${itemTitle(item, noun)} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={13} /></Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Move ${itemTitle(item, noun)} down`} disabled={i === value.length - 1} onClick={() => move(i, 1)}><ArrowDown size={13} /></Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove ${itemTitle(item, noun)}`} onClick={() => remove(i)}><Trash2 size={13} /></Button>
                </Row>
                {expanded && (
                  <div id={bodyId}>
                    <SchemaFields fields={f.fields ?? []} value={item} errors={errors} path={p} refs={refs} readOnly={readOnly}
                      onChange={next => replace(value.map((x, j) => (j === i ? next : x)))} />
                  </div>
                )}
              </Card>
            </li>
          );
        })}
      </Column>
      <Box>
        <Button size="sm" onClick={add} disabled={atMax}><Plus size={13} /> Add {noun}</Button>
      </Box>
    </Grouped>
  );
}

type UsesMode = 'fixed' | 'table' | 'formula';
const modeOf = (max: unknown): UsesMode => (Array.isArray(max) ? 'table' : isRec(max) ? 'formula' : 'fixed');

/** UsesDef: how many (fixed, per level, or a formula), when they come back, and how the sheet shows them. */
function UsesEditor({ value, onChange, errors, path }: { value: Rec; onChange: (v: unknown) => void; errors: Errors; path: string }) {
  const mode = modeOf(value.max);
  const set = (patch: Rec) => {
    const next = { ...value, ...patch };
    for (const k of Object.keys(patch)) if (patch[k] === undefined) delete next[k];
    onChange(next);
  };
  const setMode = (m: UsesMode) => set({ max: m === 'fixed' ? 1 : m === 'table' ? Array(20).fill(1) : { ability: 'cha', min: 1 } });
  const formula = isRec(value.max) ? value.max : {};
  const num = (v: string) => (v === '' ? undefined : Number(v));
  const kind = typeof value.kind === 'string' ? value.kind : 'pips';
  const err = (k: string) => errors[`${path}.${k}`];
  const numField = (label: string, k: string, v: unknown, onSet: (n: number | undefined) => void, help?: string) => (
    <Labelled f={{ key: k, label, kind: 'number', help }} error={err(k)}>{a => (
      <Input type="number" numeric width="full" value={typeof v === 'number' || typeof v === 'string' ? v : ''} onChange={e => onSet(num(e.target.value))} {...a} />
    )}</Labelled>
  );
  const dc = isRec(value.dc) ? value.dc : {};
  return (
    <Card tone="inset" pad="3" column gap="3">
      <Grid columns={{ xs: 1, '@md': 2 }} gap="md" align="start">
        <Column gap="xs">
          <Label>Number of uses</Label>
          <Segmented label="Number of uses" size="sm" value={mode} onChange={setMode}
            options={[{ value: 'fixed', label: 'Fixed' }, { value: 'table', label: 'By level' }, { value: 'formula', label: 'Formula' }]} />
        </Column>
        <Column gap="xs">
          <Label>Recharge</Label>
          <Segmented label="Recharge" size="sm" value={value.recharge === 'short' ? 'short' : 'long'} onChange={r => set({ recharge: r })}
            options={[{ value: 'short', label: 'Short rest' }, { value: 'long', label: 'Long rest' }]} />
        </Column>
        {mode === 'fixed' && numField('Uses', 'max', value.max, n => set({ max: n ?? '' }))}
        {mode === 'formula' && (
          <GridItem colSpan={{ xs: 1, '@md': 2 }}>
            <Grid columns={{ xs: 2, '@md': 4 }} gap="sm" align="start">
              {numField('× level', 'max.level', formula.level, n => set({ max: { ...formula, level: n } }))}
              <Labelled f={{ key: 'ability', label: '+ modifier', kind: 'select' }} error={err('max.ability')}>{a => (
                <Dropdown width="full" value={typeof formula.ability === 'string' ? formula.ability : ''} aria-describedby={a['aria-describedby']}
                  options={[{ value: '', label: 'None' }, ...ABILITIES.map(x => ({ value: x, label: x.toUpperCase() }))]}
                  onChange={v => set({ max: { ...formula, ability: v || undefined } })} />
              )}</Labelled>
              {numField('+ bonus', 'max.add', formula.add, n => set({ max: { ...formula, add: n } }))}
              {numField('At least', 'max.min', formula.min, n => set({ max: { ...formula, min: n } }))}
            </Grid>
            {err('max') && <ErrorText>{err('max')}</ErrorText>}
          </GridItem>
        )}
        {mode === 'table' && (
          <GridItem colSpan={{ xs: 1, '@md': 2 }}>
            <LevelsInput f={{ key: 'max', label: 'Uses at each level', kind: 'levels', min: 0, max: 99, nullItems: true, help: 'Blank: unlimited at that level. 0: none yet.' }}
              value={Array.isArray(value.max) ? value.max : undefined} onChange={v => set({ max: v ?? Array(20).fill(null) })} errors={errors} path={`${path}.max`} />
          </GridItem>
        )}
        <Labelled f={{ key: 'kind', label: 'Shown as', kind: 'select' }} error={err('kind')}>{a => (
          <Dropdown width="full" value={kind} aria-describedby={a['aria-describedby']}
            options={[{ value: 'pips', label: 'Checkboxes' }, { value: 'pool', label: 'Point pool' }, { value: 'dc', label: 'Rising DC' }]}
            onChange={k => set({ kind: k === 'pips' ? undefined : k, dc: k === 'dc' ? { base: 10, step: 5 } : undefined })} />
        )}</Labelled>
        {kind === 'pool' && (
          <Labelled f={{ key: 'unit', label: 'Unit', kind: 'text', placeholder: 'ki points' }} error={err('unit')}>{a => (
            <Input width="full" value={typeof value.unit === 'string' ? value.unit : ''} placeholder="ki points" maxLength={40}
              onChange={e => set({ unit: e.target.value || undefined })} {...a} />
          )}</Labelled>
        )}
        {kind === 'dc' && numField('First DC', 'dc.base', dc.base, n => set({ dc: { ...dc, base: n } }))}
        {kind === 'dc' && numField('DC step per use', 'dc.step', dc.step, n => set({ dc: { ...dc, step: n } }))}
        {numField('Short rest from level', 'shortFrom', value.shortFrom, n => set({ shortFrom: n }), 'Optional: recharges on a short rest from this level.')}
      </Grid>
    </Card>
  );
}

function ImageField({ f, value, onChange, error }: { f: FieldDef; value: string | null; onChange: (v: unknown) => void; error?: string }) {
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState('');
  return (
    <Grouped f={f} error={uploadError || error}>
      <Row gap="md" align="end">
        <ImageUpload url={value} size="sm" disabled={false} busy={busy} label={busy ? 'Uploading…' : value ? 'Replace' : 'Upload'}
          onFile={async file => {
            setBusy(true); setUploadError('');
            try { onChange((await api.upload(file)).url); } catch (e) { setUploadError((e as Error).message); } finally { setBusy(false); }
          }} />
        {value && <Button size="sm" variant="ghost" onClick={() => onChange(undefined)}>Remove</Button>}
      </Row>
    </Grouped>
  );
}
