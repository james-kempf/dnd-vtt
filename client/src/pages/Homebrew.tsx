// Homebrew workshop: create, edit and delete the campaign's own content of any type (spells, feats, races,
// backgrounds, classes, subclasses, class options, conditions, items, monsters) with forms generated from shared/content.ts. SRD entries are
// read-only here; "Duplicate as homebrew" starts a new entry from one. Saved content joins the reference data the
// whole table uses (Spells tab, builder, Level Up, sheet, bestiary) at once.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBlocker, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Anvil, Copy, Plus, SearchX, Trash2 } from '../ui/icons';
import { useStore } from '../lib/store';
import { useRuleset, useRulesetRefs } from '../lib/ruleset';
import { api, ApiError } from '../lib/api';
import { bus } from '../lib/bus';
import { useWiderThan } from '../lib/useWiderThan';
import { CONTENT_SCHEMAS, CONTENT_TYPES, blankContent, isContentType, srdContent, validateContent } from '../../../shared/content';
import { ordinal } from '../../../shared/rules';
import { bookAbbr, bookFilterOptions, matchesBook } from '../../../shared/sources';
import type { ContentEntry, ContentType, MonsterDef, RefData } from '../../../shared/types';
import {
  Avatar, Box, Button, Card, Chip, Column, ConfirmButton, Dialog, Dropdown, EmptyState, Grid, Heading, ListItem, Page,
  PageHeader, PageBody, Row, SearchBar, SearchInput, Text, TwoColumn, TwoColumnPane, TWO_COLUMN_SPLIT_PX,
} from '../ui';
import { SchemaFields } from '../components/ContentForm';

type Rec = Record<string, unknown>;
type Source = 'homebrew' | 'srd';
/** One row of the list: a homebrew entry, or an SRD entry offered for duplication. */
interface Item { id: string; name: string; source: Source; data: Rec; entry?: ContentEntry }
/** The open form, with the type it was opened for: the type can change under it (the rail link, browser Back). */
type Selection = { kind: 'new'; type: ContentType; seed: Rec } | { kind: 'item'; type: ContentType; id: string; source: Source } | null;

const typeOf = (search: URLSearchParams): ContentType => {
  const t = search.get('type');
  return isContentType(t) ? t as ContentType : 'spell';
};

const CARD_TRACKS = 'repeat(auto-fill, minmax(min(100%, 13.5rem), 1fr))';

const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One line under the name in the list and the editor header. */
function summary(type: ContentType, d: Rec, refs: RefData | null): string {
  const line = summaryLine(type, d, refs);
  return type === 'class' ? line : capFirst(line); // "d8 · full caster" keeps its lower-case die
}
function summaryLine(type: ContentType, d: Rec, refs: RefData | null): string {
  const s = (k: string) => (d[k] === undefined || d[k] === null ? '' : String(d[k]));
  const className = (id: string) => refs?.classes.find(c => c.id === id)?.name ?? `${id} (missing)`;
  switch (type) {
    case 'spell': return Number(d.level) === 0 ? `${s('school')} cantrip` : `${ordinal(Number(d.level) || 1)}-level ${s('school').toLowerCase()}`;
    case 'feat': {
      const p = d.prereq as { ability?: string; min?: number; level?: number } | undefined;
      const req = [p?.ability ? `${p.ability.toUpperCase()} ${p.min ?? ''}`.trim() : '', p?.level ? `level ${p.level}` : '', s('prereqText')].filter(Boolean);
      return req.length ? `Requires ${req.join(', ')}` : 'No prerequisite';
    }
    case 'race': return `${s('size')} · speed ${s('speed')} ft`;
    case 'background': return s('feature');
    case 'class': return `d${s('hitDie')} · ${d.caster === 'none' ? 'no spellcasting' : d.caster === 'artificer' ? 'half caster (rounded up)' : `${s('caster')} caster`}`;
    case 'subclass': return className(s('classId'));
    case 'option': {
      const n = Array.isArray(d.options) ? d.options.length : 0;
      const into = d.group ? refs?.options.find(g => g.id === d.group)?.name ?? `${s('group')} (missing)` : '';
      return `${n} ${n === 1 ? 'option' : 'options'}${into ? ` · adds to ${into}` : ''}`;
    }
    case 'condition': return s('short');
    case 'weapon': return `${s('damage')} ${s('damageType')} · ${s('category')}`;
    case 'armor': return `AC ${s('ac')} · ${s('type')}`;
    case 'gear': return [s('cost'), d.weight !== undefined ? `${s('weight')} lb` : ''].filter(Boolean).join(' · ');
    case 'magicItem': return [s('rarity'), s('itemType'), d.attunement ? 'attunement' : ''].filter(Boolean).join(' · ');
    case 'monster': return `CR ${s('cr')} · ${s('size')} ${s('type')}`;
  }
}

export default function Homebrew() {
  const { campaignId } = useParams();
  const cid = Number(campaignId);
  // Full refs for the editor (validation, pickers of what homebrew may attach to); `browse` for the reference list,
  // which shows only the campaign ruleset's entries. Homebrew itself is listed whatever the ruleset.
  const refs = useStore(s => s.refs);
  const browse = useRulesetRefs();
  const ruleset = useRuleset();
  const showToast = useStore(s => s.showToast);
  const [params, setParams] = useSearchParams();
  const type = typeOf(params);
  const schema = CONTENT_SCHEMAS[type];
  const [source, setSource] = useState<Source>('homebrew');
  const [q, setQ] = useState('');
  // Sourcebook filter for the reference list (SRD 5.1 or one book); reset with the type or source.
  const [book, setBook] = useState('');
  const [entries, setEntries] = useState<ContentEntry[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [srdMonsters, setSrdMonsters] = useState<MonsterDef[] | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [dirty, setDirty] = useState(false);
  // Bumped on every save, so the editor reopens on the stored entry (with the ids the server filled in), and on
  // every confirmed discard, so reopening the same entry starts from it again.
  const [saves, setSaves] = useState(0);
  const [pageRef, wide] = useWiderThan(TWO_COLUMN_SPLIT_PX);
  const request = useRef(0);

  const load = async () => {
    const n = ++request.current;
    setLoading(true);
    try {
      const list = await api.content(cid);
      if (n !== request.current) return;
      setEntries(list); setLoadError(false);
    } catch {
      if (n === request.current) setLoadError(true);
    } finally {
      if (n === request.current) setLoading(false);
    }
  };
  useEffect(() => { void load(); }, [cid]); // eslint-disable-line react-hooks/exhaustive-deps
  // Someone at the table (or this tab) changed homebrew: the list follows.
  useEffect(() => bus.on('content:changed', () => void load()), [cid]); // eslint-disable-line react-hooks/exhaustive-deps
  // The server filters reference monsters by the campaign ruleset: a GM switch drops the cached list.
  useEffect(() => setSrdMonsters(null), [ruleset]);
  useEffect(() => {
    if (type !== 'monster' || source !== 'srd' || srdMonsters) return;
    api.monsters(cid).then(list => setSrdMonsters(list.filter(m => !m.campaignId))).catch(() => setLoadError(true));
  }, [type, source, srdMonsters, cid]);

  // Bestiary's "Custom monster" opens a new monster form here (?type=monster&new=1).
  useEffect(() => {
    if (params.get('new') !== '1') return;
    setSelection({ kind: 'new', type, seed: blankContent(type) });
    setParams(p => { p.delete('new'); return p; }, { replace: true });
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = useMemo<Item[]>(() => {
    if (source === 'homebrew') {
      return (entries ?? []).filter(e => e.type === type).map(e => ({ id: e.id, name: e.name, source, data: e.data as unknown as Rec, entry: e }));
    }
    const list = type === 'monster' ? (srdMonsters ?? []) : browse ? srdContent(type, browse) : [];
    return (list as Rec[]).map(d => ({ id: String(d.id), name: String(d.name), source, data: d }));
  }, [entries, srdMonsters, browse, type, source]);
  const needle = q.trim().toLowerCase();
  const bookOptions = useMemo(() => bookFilterOptions(items.map(i => i.data as { book?: string })), [items]);
  const bookOn = source === 'srd' && bookOptions.some(o => o.value === book) ? book : '';
  const shown = useMemo(() => items.filter(i => (!needle || i.name.toLowerCase().includes(needle)) && matchesBook(i.data as { book?: string }, bookOn)).sort((a, b) => a.name.localeCompare(b.name)), [items, needle, bookOn]);
  const counts = useMemo(() => {
    const out = Object.fromEntries(CONTENT_TYPES.map(t => [t, 0])) as Record<ContentType, number>;
    for (const e of entries ?? []) out[e.type]++;
    return out;
  }, [entries]);

  // A form opened for another type is closed by the effect below; until then it is not shown.
  const open = selection?.type === type ? selection : null;
  const selected = open?.kind === 'item' ? items.find(i => i.id === open.id && i.source === open.source) ?? null : null;
  const ready = source === 'homebrew' ? entries !== null : type === 'monster' ? srdMonsters !== null : refs !== null;

  /** Moving away from an edited form asks first, so a misclick does not lose the work. */
  const leave = () => !dirty || window.confirm('Discard your unsaved changes?');
  const choose = (next: Selection) => {
    if (!leave()) return;
    if (dirty) setSaves(n => n + 1);
    setDirty(false); setSelection(next);
  };
  // Closing the tab or reloading asks too.
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [dirty]);
  // So does leaving the page in the app (rail, lobby, browser Back) or its type (the type picker, or the rail
  // link, which drops ?type=).
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    dirty && (currentLocation.pathname !== nextLocation.pathname || typeOf(new URLSearchParams(nextLocation.search)) !== type));
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm('Discard your unsaved changes?')) blocker.proceed(); else blocker.reset();
  }, [blocker]);
  // Once the type has changed (the blocker already asked), the form for the old one closes.
  const shownType = useRef(type);
  useEffect(() => {
    if (shownType.current === type) return;
    shownType.current = type;
    setQ('');
    setDirty(false); setSelection(s => (s && s.type !== type ? null : s));
  }, [type]);
  // The open entry was deleted at another screen: its form is gone, so say so rather than keep asking about it.
  const shownName = useRef('');
  useEffect(() => { if (selected) shownName.current = selected.name; }, [selected]);
  useEffect(() => {
    if (open?.kind !== 'item' || !ready || selected) return;
    showToast(`${shownName.current || 'That entry'} was deleted by someone else.`);
    setDirty(false); setSelection(null);
  }, [open, ready, selected]); // eslint-disable-line react-hooks/exhaustive-deps
  /** An open SRD or homebrew entry belongs to one source's list, so switching source closes it. */
  const changeSource = (s: Source) => {
    if (s === source) return;
    if (selection?.kind === 'item') {
      if (!leave()) return;
      setDirty(false); setSelection(null);
    }
    setSource(s); setQ(''); setBook('');
  };
  const setType = (t: ContentType) => {
    // The blocker asks about unsaved changes; the effect on type closes the form.
    if (t === type) return;
    setParams(p => { p.set('type', t); return p; }, { replace: true });
  };
  const startNew = () => choose({ kind: 'new', type, seed: blankContent(type) });
  const duplicate = (item: Item) => {
    const seed: Rec = structuredClone(item.data);
    delete seed.id; delete seed.source; delete seed.campaignId;
    // A class's subclasses are separate entries in homebrew; duplicate them one by one.
    if (type === 'class') delete seed.subclasses;
    // Copied options get ids of their own, so they can join the group they came from.
    if (type === 'option' && Array.isArray(seed.options)) for (const o of seed.options as Rec[]) { delete o.id; delete o.source; }
    seed.name = `${item.name} (copy)`;
    setSource('homebrew');
    choose({ kind: 'new', type, seed });
  };

  const onSaved = (e: ContentEntry) => {
    setDirty(false);
    setSaves(n => n + 1);
    setEntries(list => [...(list ?? []).filter(x => x.id !== e.id), e]);
    setSource('homebrew');
    setSelection({ kind: 'item', type: e.type, id: e.id, source: 'homebrew' });
  };
  const onDeleted = (id: string) => {
    setDirty(false);
    setEntries(list => (list ?? []).filter(x => x.id !== id));
    setSelection(null);
  };

  const editorKey = open?.kind === 'new' ? `new:${saves}` : selected ? `${selected.source}:${selected.id}:${saves}` : 'none';
  const editor = open?.kind === 'new'
    ? <ContentEditor key={editorKey} cid={cid} type={type} refs={refs} initial={open.seed} onDirty={setDirty} onSaved={onSaved} onDeleted={onDeleted} onCancel={() => choose(null)} />
    : selected
      ? <ContentEditor key={editorKey} cid={cid} type={type} refs={refs} item={selected} initial={selected.data} onDirty={setDirty} onSaved={onSaved} onDeleted={onDeleted}
          onDuplicate={() => duplicate(selected)} onCancel={() => choose(null)} />
      : null;

  return (
    <Page>
      <PageHeader title="Homebrew" actions={
        <Button variant="gold" onClick={startNew}><Plus size={15} /> New {schema.label.toLowerCase()}</Button>
      } />

      <PageBody ref={pageRef}>
        <TwoColumn ratio="listContainer">
          <Box as="section" container column gap="4" minWidth0 aria-label={`${schema.plural} list`}>
            <SearchBar responsive="container">
              <SearchInput placeholder="Search by name" value={q} onChange={e => setQ(e.target.value)} aria-label={`Search ${schema.plural.toLowerCase()}`}
                onKeyDown={e => { if (e.key === 'Escape' && q) { e.preventDefault(); setQ(''); } }} />
              <Dropdown value={type} onChange={setType} aria-label="Content type"
                options={CONTENT_TYPES.map(t => ({ value: t, label: counts[t] ? `${CONTENT_SCHEMAS[t].plural} (${counts[t]})` : CONTENT_SCHEMAS[t].plural }))} />
              <Dropdown value={source} onChange={changeSource} aria-label="Source"
                options={[{ value: 'homebrew', label: 'Homebrew' }, { value: 'srd', label: 'Reference' }]} />
              {source === 'srd' && bookOptions.length > 2 && (
                <Dropdown value={bookOn} onChange={setBook} aria-label="Sourcebook" options={bookOptions} />
              )}
            </SearchBar>
            {source === 'srd' && <Text size="xs" tone="muted">Reference entries (SRD and sourcebooks) are read-only. Open one and duplicate it to start a homebrew version.</Text>}
            {loadError ? (
              <EmptyState icon={<AlertTriangle size={28} />} title="Couldn't load the content">
                <Column gap="md" align="center">
                  <span>Check that the server is running, then try again.</span>
                  <Button onClick={() => { setSrdMonsters(null); void load(); }} disabled={loading}>{loading ? 'Retrying…' : 'Retry'}</Button>
                </Column>
              </EmptyState>
            ) : !ready ? (
              <Text size="sm" tone="muted" role="status">Loading {schema.plural.toLowerCase()}…</Text>
            ) : shown.length === 0 ? (
              needle || bookOn ? (
                <EmptyState icon={<SearchX size={28} />} title={needle ? `No ${schema.plural.toLowerCase()} match “${q.trim()}”` : `No ${schema.plural.toLowerCase()} from this source`}>
                  <Button onClick={() => { setQ(''); setBook(''); }}>Clear filters</Button>
                </EmptyState>
              ) : (
                <EmptyState icon={<Anvil size={28} />} title={`No homebrew ${schema.plural.toLowerCase()} yet`}>
                  <Column gap="md" align="center">
                    <span>Create one from scratch, or start from an SRD {schema.label.toLowerCase()}.</span>
                    <Row gap="sm" justify="center" wrap>
                      <Button variant="gold" onClick={startNew}><Plus size={14} /> New {schema.label.toLowerCase()}</Button>
                      <Button onClick={() => changeSource('srd')}>Browse reference content</Button>
                    </Row>
                  </Column>
                </EmptyState>
              )
            ) : (
              <>
                <Text size="xs" tone="muted" role="status">{shown.length} {shown.length === 1 ? schema.label.toLowerCase() : schema.plural.toLowerCase()}</Text>
                <Grid as="ul" tracks={CARD_TRACKS} gap="2.5" aria-busy={loading}>
                  {shown.map(i => {
                    const active = selected?.id === i.id && selected.source === i.source;
                    return (
                      <ListItem key={`${i.source}:${i.id}`}>
                        <Card as="button" type="button" interactive block pad="3.5" textLeft tone={active ? 'raisedSelected' : 'raised'}
                          onClick={() => choose({ kind: 'item', type, id: i.id, source: i.source })} aria-pressed={active}>
                          <Row as="span" gap="md" align="center">
                            <Avatar as="span" size="md" tone="line" initial={i.name.charAt(0).toUpperCase()} />
                            <Column as="span" grow gap="none">
                              <Row as="span" gap="sm" align="start" justify="space-between">
                                <Text as="span" block tone="parch" leading="snug">{i.name}</Text>
                                {i.source === 'homebrew' ? <Chip tone="gold" className="shrink-0">homebrew</Chip>
                                  : typeof i.data.book === 'string' ? <Chip tone="muted" className="shrink-0">{bookAbbr(i.data.book)}</Chip> : null}
                              </Row>
                              <Text as="span" block size="xs" tone="muted">{summary(type, i.data, refs)}</Text>
                            </Column>
                          </Row>
                        </Card>
                      </ListItem>
                    );
                  })}
                </Grid>
              </>
            )}
          </Box>

          {wide && (
            <TwoColumnPane aria-label={`${schema.label} editor`}>
              {editor ?? (
                <EmptyState icon={<Anvil size={28} />} title={`Choose or create a ${schema.label.toLowerCase()}`}>
                  Pick one from the list to edit it, or use New {schema.label.toLowerCase()}.
                </EmptyState>
              )}
            </TwoColumnPane>
          )}
        </TwoColumn>
      </PageBody>

      {!wide && editor && (
        <Dialog title={open?.kind === 'new' ? `New ${schema.label.toLowerCase()}` : `${schema.label} details`} size="wide" onClose={() => choose(null)}>{editor}</Dialog>
      )}
    </Page>
  );
}

/** The form for one entry: editable for homebrew and new entries, read-only (with Duplicate) for SRD ones. */
function ContentEditor({ cid, type, refs, item, initial, onDirty, onSaved, onDeleted, onDuplicate, onCancel }: {
  cid: number; type: ContentType; refs: RefData | null; item?: Item; initial: Rec;
  onDirty: (d: boolean) => void; onSaved: (e: ContentEntry) => void; onDeleted: (id: string) => void;
  onDuplicate?: () => void; onCancel: () => void;
}) {
  const schema = CONTENT_SCHEMAS[type];
  const showToast = useStore(s => s.showToast);
  const [draft, setDraft] = useState<Rec>(() => structuredClone(initial));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [serverError, setServerError] = useState('');
  const readOnly = item?.source === 'srd';
  const isNew = !item;
  const dirty = !readOnly && JSON.stringify(draft) !== JSON.stringify(initial);
  useEffect(() => { onDirty(dirty); }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const check = (d: Rec) => validateContent(type, d, { refs, id: item?.id ?? '' });
  const change = (next: Rec) => {
    setDraft(next);
    setServerError('');
    // After a first save attempt, errors follow the edits.
    if (tried) { const r = check(next); setErrors(r.ok ? {} : r.errors); }
  };

  const save = async () => {
    setTried(true);
    const r = check(draft);
    if (!r.ok) { setErrors(r.errors); return; }
    setErrors({});
    setBusy('save');
    try {
      const { id: _id, ...data } = r.value as unknown as Rec; // eslint-disable-line @typescript-eslint/no-unused-vars
      const saved = isNew ? await api.createContent(cid, type, data) : await api.updateContent(cid, item!.id, data);
      showToast(`${saved.name} saved.`);
      onSaved(saved);
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setErrors(e.fields);
      setServerError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!item) return;
    setBusy('delete');
    try {
      await api.deleteContent(cid, item.id);
      showToast(`${item.name} deleted.`);
      onDeleted(item.id);
    } catch (e) {
      setServerError((e as Error).message);
      setBusy(null);
    }
  };

  const errorCount = Object.keys(errors).length;
  const name = typeof draft.name === 'string' && draft.name.trim() ? draft.name.trim() : `New ${schema.label.toLowerCase()}`;
  return (
    <Card as="article" pad="5" column gap="4" className="@container">
      <Column gap="xs">
        <Row gap="sm" justify="space-between" align="start">
          <Heading level={2} size="xl" font="display">{name}</Heading>
          <Chip tone={readOnly ? 'plain' : 'gold'} className="shrink-0">{readOnly ? bookAbbr(typeof draft.book === 'string' ? draft.book : undefined) : isNew ? 'new' : 'homebrew'}</Chip>
        </Row>
        <Text size="sm" tone="muted" leading="snug">{summary(type, draft, refs)}</Text>
      </Column>

      {readOnly && (
        <Card tone="inset" pad="3" column gap="2">
          <Text size="sm" tone="parch90">Reference content is read-only. Duplicate it to make your own version; the original stays as it is.</Text>
          <Box><Button variant="gold" onClick={onDuplicate}><Copy size={14} /> Duplicate as homebrew</Button></Box>
        </Card>
      )}
      {type === 'class' && !readOnly && (
        <Text size="xs" tone="muted">Subclasses are separate entries: create them under Subclasses and pick this class.</Text>
      )}

      {/* Not a <form>: the list and chip buttons inside would submit it. Saving is the button below. */}
      <div>
        <Column as="fieldset" gap="md" disabled={readOnly || busy !== null} className="min-w-0">
          <SchemaFields fields={schema.fields} value={draft} onChange={change} errors={errors} path="" refs={refs} readOnly={readOnly} />
        </Column>

        {!readOnly && (
          <Column gap="sm" className="mt-5 border-t border-line-soft pt-4">
            {(errorCount > 0 || serverError) && (
              <Text size="sm" tone="enemy" role="alert">
                {errorCount > 0 ? `Fix the ${errorCount === 1 ? 'highlighted field' : `${errorCount} highlighted fields`} to save.` : serverError}
              </Text>
            )}
            <Row gap="sm" justify="space-between" align="center" wrap>
              <Row gap="sm">
                {!isNew && (
                  <ConfirmButton size="sm" variant="ghost" label={`Delete ${item!.name}`} onConfirm={() => void remove()}
                    idle={<><Trash2 size={14} /> {busy === 'delete' ? 'Deleting…' : 'Delete'}</>} armed={<><Trash2 size={14} /> Delete for good</>} />
                )}
              </Row>
              <Row gap="sm">
                <Button type="button" onClick={() => (dirty && !isNew ? change(structuredClone(initial)) : onCancel())} disabled={busy !== null}>
                  {dirty && !isNew ? 'Discard changes' : 'Cancel'}
                </Button>
                <Button variant="gold" onClick={() => void save()} disabled={busy !== null || (!dirty && !isNew)} aria-busy={busy === 'save'}>
                  {busy === 'save' ? 'Saving…' : isNew ? `Create ${schema.label.toLowerCase()}` : 'Save changes'}
                </Button>
              </Row>
            </Row>
          </Column>
        )}
      </div>
    </Card>
  );
}
