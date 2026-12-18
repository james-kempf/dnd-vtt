// SRD and sourcebook bestiary plus the campaign's custom monsters (created and edited on the Homebrew page). Cards drag onto the
// map; stat blocks roll on click.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, Plus, SearchX, Skull } from '../ui/icons';
import { useStore } from '../lib/store';
import { useRuleset } from '../lib/ruleset';
import { api } from '../lib/api';
import { live } from '../lib/socket';
import { bus } from '../lib/bus';
import type { MonsterDef } from '../../../shared/types';
import { bookAbbr, bookFilterOptions, matchesBook } from '../../../shared/sources';
import { Avatar, Box, Button, Card, Chip, Column, Dialog, EmptyState, Grid, LinkButton, ListItem, Page, PageHeader, PageBody, Row, SearchBar, SearchInput, Dropdown, Text, TwoColumn, TwoColumnPane, TWO_COLUMN_SPLIT_PX } from '../ui';
import StatBlock from '../components/StatBlock';
import { DRAG_TYPE } from '../lib/rules-ui';
import { useWiderThan } from '../lib/useWiderThan';

type Monster = MonsterDef & { id: string; campaignId: number | null };
/** Custom monsters count as homebrew for the source filter. */
const sourceOf = (m: Monster) => ({ book: m.book, source: m.campaignId ? 'homebrew' : undefined });

const TYPES = ['', 'beast', 'humanoid', 'undead', 'monstrosity', 'giant', 'construct', 'dragon', 'fiend', 'celestial', 'elemental', 'fey', 'ooze', 'plant', 'aberration'];
const STANDARD_CRS = ['0', '1/8', '1/4', '1/2', ...Array.from({ length: 30 }, (_, i) => String(i + 1))];
const crValue = (cr: string) => { const [n, d] = cr.split('/').map(Number); return d ? n / d : Number.isFinite(n) ? n : Infinity; };
const SIZE_FOR: Record<string, 1 | 2 | 3> = { tiny: 1, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 3 };
// Two cards across once each can be 216px wide; one below that.
const CARD_TRACKS = 'repeat(auto-fill, minmax(min(100%, 13.5rem), 1fr))';

export default function Bestiary() {
  const { campaignId } = useParams();
  const cid = Number(campaignId);
  const identity = useStore(s => s.identity)!;
  const scene = useStore(s => s.scene);
  const showToast = useStore(s => s.showToast);
  // The server lists the campaign ruleset's monsters (plus custom ones); a GM switch reloads the list.
  const ruleset = useRuleset();
  const gm = identity.role === 'gm';
  const [q, setQ] = useState('');
  const [cr, setCr] = useState('');
  const [type, setType] = useState('');
  const [book, setBook] = useState('');
  const [all, setList] = useState<Monster[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  // Side by side, the stat block is a pane beside the list. Stacked, it opens in a dialog so a click shows it.
  const [pageRef, wide] = useWiderThan(TWO_COLUMN_SPLIT_PX);
  const [sheetOpen, setSheetOpen] = useState(false);
  // The pane replaces the dialog once wide; close it so narrowing again does not reopen it unasked.
  useEffect(() => { if (wide) setSheetOpen(false); }, [wide]);
  const request = useRef(0);

  const reload = async () => {
    const n = ++request.current;
    setLoading(true);
    try {
      const rows = await api.monsters(cid, q, cr, type);
      if (n !== request.current) return;
      setList(rows); setError(false); setLoaded(true);
    } catch {
      if (n === request.current) setError(true);
    } finally {
      if (n === request.current) setLoading(false);
    }
  };
  useEffect(() => { const t = setTimeout(() => void reload(), 180); return () => clearTimeout(t); }, [q, cr, type, cid, ruleset]); // eslint-disable-line react-hooks/exhaustive-deps
  // A custom monster created, edited or deleted anywhere at the table.
  useEffect(() => bus.on('content:changed', (p: { type: string }) => { if (p.type === 'monster') void reload(); }), [q, cr, type, cid]); // eslint-disable-line react-hooks/exhaustive-deps

  // Standard CRs plus any other value a custom monster uses, in numeric order.
  // The server filters by name, CR and type; the source filter applies here.
  const list = useMemo(() => all.filter(m => matchesBook(sourceOf(m), book)), [all, book]);
  const bookOptions = useMemo(() => bookFilterOptions(all.map(sourceOf)), [all]);
  const crs = useMemo(() => {
    const seen = new Set([...STANDARD_CRS, ...list.map(m => m.cr), ...(cr ? [cr] : [])]);
    return [...seen].sort((a, b) => crValue(a) - crValue(b));
  }, [list, cr]);
  const filtered = Boolean(q.trim() || cr || type || book);
  const clearFilters = () => { setQ(''); setCr(''); setType(''); setBook(''); };

  const selected = useMemo(() => list.find(m => m.id === sel) ?? (wide ? list[0] : undefined) ?? null, [list, sel, wide]);
  const pick = (id: string) => { setSel(id); if (!wide) setSheetOpen(true); };
  const drop = (m: MonsterDef) => ({ kind: 'monster' as const, refId: m.id, name: m.name, portrait: m.portrait ?? null, size: SIZE_FOR[m.size.toLowerCase()] ?? 1, hp: m.hp, maxHp: m.hp });

  const place = (m: MonsterDef) => {
    if (!scene) return showToast('Open a scene on the Table first.', 'error');
    const d = drop(m);
    live.upsertToken(scene.id, { id: '', kind: 'monster', name: d.name, x: scene.mapWidth / 2 - 35, y: scene.mapHeight / 2 - 35, size: d.size, faction: 'enemy', hp: d.hp, maxHp: d.maxHp, conditions: [], portrait: d.portrait, refId: m.id, hidden: false, layer: 'token' });
    showToast(`${m.name} placed on the map.`);
  };

  const remove = async (m: Monster) => {
    try {
      await api.deleteMonster(cid, m.id);
      showToast(`${m.name} deleted.`);
      setSel(null); setSheetOpen(false); void reload();
    } catch (e) {
      showToast(`Could not delete ${m.name}: ${(e as Error).message}`, 'error');
    }
  };

  const statBlock = selected && (
    <StatBlock m={selected}
      onRoll={(expr, label) => live.roll({ expression: expr, label })}
      onPlace={gm ? () => place(selected) : undefined}
      onDelete={selected.campaignId ? () => void remove(selected) : undefined} />
  );

  return (
    <Page>
      <PageHeader title="Bestiary" actions={
        <LinkButton variant="gold" to="../homebrew?type=monster&new=1"><Plus size={15} /> Custom monster</LinkButton>
      } />

      {/* The container the layout follows: the page's own width, not the window's (the rail and dock take part of it). */}
      <PageBody ref={pageRef}>
        <TwoColumn ratio="listContainer">
          <Box as="section" container column gap="4" minWidth0 aria-label="Monster list">
            <SearchBar responsive="container">
              <SearchInput placeholder="Search by name" value={q} onChange={e => setQ(e.target.value)} aria-label="Search monsters"
                onKeyDown={e => { if (e.key === 'Escape' && q) { e.preventDefault(); setQ(''); } }} />
              <Dropdown value={cr} onChange={setCr} aria-label="Challenge rating"
                options={[{ value: '', label: 'Any CR' }, ...crs.map(c => ({ value: c, label: `CR ${c}` }))]} />
              <Dropdown value={type} onChange={setType} aria-label="Creature type"
                options={TYPES.map(t => ({ value: t, label: t ? t[0].toUpperCase() + t.slice(1) : 'Any type' }))} />
              <Dropdown value={book} onChange={setBook} aria-label="Source" options={bookOptions} />
            </SearchBar>
            {gm && !error && list.length > 0 && <Text size="xs" tone="muted">Drag a monster onto the map, or use Place on map in its stat block.</Text>}
            {error ? (
              <EmptyState icon={<AlertTriangle size={28} />} title="Couldn't load the bestiary">
                <Column gap="md" align="center">
                  <span>Check that the server is running, then try again.</span>
                  <Button onClick={() => void reload()} disabled={loading}>{loading ? 'Retrying…' : 'Retry'}</Button>
                </Column>
              </EmptyState>
            ) : !loaded ? (
              <Text size="sm" tone="muted" role="status">Loading the bestiary…</Text>
            ) : list.length === 0 && !loading ? (
              filtered ? (
                <EmptyState icon={<SearchX size={28} />} title={q.trim() ? `No monsters match “${q.trim()}”` : 'No monsters match these filters'}>
                  <Button onClick={clearFilters}>Clear filters</Button>
                </EmptyState>
              ) : (
                <EmptyState icon={<Skull size={28} />} title="The bestiary is empty">Create a custom monster to add one.</EmptyState>
              )
            ) : (
              <Grid as="ul" tracks={CARD_TRACKS} gap="2.5" aria-busy={loading} className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
                {list.map(m => {
                  const active = selected?.id === m.id;
                  return (
                    <ListItem key={m.id}>
                      <Card as="button" type="button" interactive block pad="3.5" textLeft tone={active ? 'raisedSelected' : 'raised'}
                        draggable={gm}
                        onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(drop(m))); e.dataTransfer.effectAllowed = 'copy'; }}
                        onClick={() => pick(m.id)} aria-pressed={active}>
                        <Row as="span" gap="md" align="center">
                          <Avatar as="span" size="md" tone="line" initial={m.cr} />
                          <Column as="span" grow gap="none">
                            {/* The name wraps rather than truncating; the chip sits beside it so it never gets cut. */}
                            <Row as="span" gap="sm" align="start" justify="space-between">
                              <Text as="span" block tone="parch" leading="snug">{m.name}</Text>
                              {m.campaignId ? <Chip tone="gold" className="shrink-0">homebrew</Chip>
                                : m.book ? <Chip tone="muted" className="shrink-0">{bookAbbr(m.book)}</Chip> : null}
                            </Row>
                            <Text as="span" block size="xs" tone="muted" capitalize>{m.size} {m.type.split(' (')[0]}</Text>
                            <Text as="span" block size="tiny" tone="faint" numeric>AC {m.ac} · {m.hp} HP</Text>
                          </Column>
                        </Row>
                      </Card>
                    </ListItem>
                  );
                })}
              </Grid>
            )}
          </Box>

          {wide && statBlock && <TwoColumnPane aria-label="Stat block">{statBlock}</TwoColumnPane>}
        </TwoColumn>
      </PageBody>

      {!wide && sheetOpen && statBlock && (
        <Dialog title="Stat block" onClose={() => setSheetOpen(false)}>{statBlock}</Dialog>
      )}
    </Page>
  );
}
