// SRD bestiary + custom monster creator. Cards drag onto the map; stat blocks roll on click.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, Plus, SearchX, Skull, Trash2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { api } from '../lib/api';
import { live } from '../lib/socket';
import { ABILITIES, type Ability } from '../../../shared/rules';
import type { MonsterAction, MonsterDef } from '../../../shared/types';
import { Avatar, Box, Button, Card, Chip, Column, Dialog, EmptyState, Field, Grid, Heading, ImageUpload, Input, ListItem, NumberStepper, Page, PageHeader, Row, SearchBar, SearchInput, Dropdown, Text, TwoColumn, TwoColumnPane, TWO_COLUMN_SPLIT_PX } from '../ui';
import StatBlock from '../components/StatBlock';
import { DRAG_TYPE } from '../lib/rules-ui';

type Monster = MonsterDef & { id: string; campaignId: number | null };

const TYPES = ['', 'beast', 'humanoid', 'undead', 'monstrosity', 'giant', 'construct', 'dragon', 'fiend', 'celestial', 'elemental', 'fey', 'ooze', 'plant', 'aberration'];
const STANDARD_CRS = ['0', '1/8', '1/4', '1/2', ...Array.from({ length: 30 }, (_, i) => String(i + 1))];
const crValue = (cr: string) => { const [n, d] = cr.split('/').map(Number); return d ? n / d : Number.isFinite(n) ? n : Infinity; };
const SIZE_FOR: Record<string, 1 | 2 | 3> = { tiny: 1, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 3 };
// Two cards across once each can be 216px wide; one below that.
const CARD_TRACKS = 'repeat(auto-fill, minmax(min(100%, 13.5rem), 1fr))';

/** True while the element is at least `px` wide. Read before paint so the first frame uses the right layout. */
function useWiderThan(px: number) {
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

export default function Bestiary() {
  const { campaignId } = useParams();
  const cid = Number(campaignId);
  const identity = useStore(s => s.identity)!;
  const scene = useStore(s => s.scene);
  const showToast = useStore(s => s.showToast);
  const gm = identity.role === 'gm';
  const [q, setQ] = useState('');
  const [cr, setCr] = useState('');
  const [type, setType] = useState('');
  const [list, setList] = useState<Monster[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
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
  useEffect(() => { const t = setTimeout(() => void reload(), 180); return () => clearTimeout(t); }, [q, cr, type, cid]); // eslint-disable-line react-hooks/exhaustive-deps

  // Standard CRs plus any other value a custom monster uses, in numeric order.
  const crs = useMemo(() => {
    const all = new Set([...STANDARD_CRS, ...list.map(m => m.cr), ...(cr ? [cr] : [])]);
    return [...all].sort((a, b) => crValue(a) - crValue(b));
  }, [list, cr]);
  const filtered = Boolean(q.trim() || cr || type);
  const clearFilters = () => { setQ(''); setCr(''); setType(''); };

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
    <Page width="xl">
      <PageHeader kicker="SRD compendium" title="Bestiary" actions={
        <Button variant="gold" onClick={() => setCreating(true)}><Plus size={15} /> Custom monster</Button>
      } />

      {/* The container the layout follows: the page's own width, not the window's (the rail and dock take part of it). */}
      <div ref={pageRef} className="@container">
        <TwoColumn ratio="listContainer">
          <Box as="section" container column gap="4" minWidth0 aria-label="Monster list">
            <SearchBar responsive="container">
              <SearchInput placeholder="Search by name" value={q} onChange={e => setQ(e.target.value)} aria-label="Search monsters"
                onKeyDown={e => { if (e.key === 'Escape' && q) { e.preventDefault(); setQ(''); } }} />
              <Dropdown value={cr} onChange={setCr} aria-label="Challenge rating"
                options={[{ value: '', label: 'Any CR' }, ...crs.map(c => ({ value: c, label: `CR ${c}` }))]} />
              <Dropdown value={type} onChange={setType} aria-label="Creature type"
                options={TYPES.map(t => ({ value: t, label: t ? t[0].toUpperCase() + t.slice(1) : 'Any type' }))} />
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
                              {m.campaignId ? <Chip tone="gold" className="shrink-0">custom</Chip> : null}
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
      </div>

      {!wide && sheetOpen && statBlock && (
        <Dialog title="Stat block" onClose={() => setSheetOpen(false)}>{statBlock}</Dialog>
      )}

      {creating && <MonsterCreator cid={cid} onClose={() => setCreating(false)} onSaved={(m) => { setCreating(false); pick(m.id); void reload(); }} />}
    </Page>
  );
}

const blankMonster = (): MonsterDef => ({
  id: '', name: '', size: 'Medium', type: 'beast', alignment: 'unaligned', cr: '1', ac: 12, acNote: '',
  hp: 20, hpFormula: '4d8+4', speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  senses: 'passive Perception 10', languages: '—', traits: [], actions: [{ name: 'Attack', kind: 'attack', attackBonus: 4, reach: '5 ft.', damage: '1d6+2', damageType: 'slashing', desc: '' }],
  portrait: null,
});

function MonsterCreator({ cid, onClose, onSaved }: { cid: number; onClose: () => void; onSaved: (m: MonsterDef) => void }) {
  const [m, setM] = useState<MonsterDef>(blankMonster);
  const [err, setErr] = useState('');
  const [uploading, setUploading] = useState(false);
  const showToast = useStore(s => s.showToast);
  const set = (p: Partial<MonsterDef>) => setM(x => ({ ...x, ...p }));
  const setAction = (i: number, p: Partial<MonsterAction>) => set({ actions: m.actions.map((a, j) => (j === i ? { ...a, ...p } : a)) });

  const save = async () => {
    if (!m.name.trim()) return setErr('Give the monster a name.');
    try {
      const saved = await api.createMonster(cid, { ...m, name: m.name.trim(), actions: m.actions.map(a => ({ ...a, desc: a.desc || (a.kind === 'attack' ? `Melee or ranged: +${a.attackBonus ?? 0} to hit. Hit: ${a.damage ?? ''} ${a.damageType ?? ''}.` : '') })) });
      onSaved(saved);
      showToast(`${saved.name} added to the bestiary.`);
    } catch (e) { setErr((e as Error).message); }
  };

  return (
    <Dialog title="Create a custom monster" onClose={onClose} size="wide">
      <Grid columns={{ xs: 1, md: 3 }} gap="md">
        <Field label="Name"><Input value={m.name} onChange={e => set({ name: e.target.value })} maxLength={60} /></Field>
        <Field label="Size"><Dropdown value={m.size} onChange={size => set({ size })} options={['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'].map(s => ({ value: s, label: s }))} /></Field>
        <Field label="Type"><Input value={m.type} onChange={e => set({ type: e.target.value })} maxLength={60} /></Field>
        <Field label="Challenge rating"><Input value={m.cr} onChange={e => set({ cr: e.target.value })} maxLength={6} /></Field>
        <Field label="Armor class"><Input type="number" numeric value={m.ac} onChange={e => set({ ac: Number(e.target.value) || 0 })} /></Field>
        <Field label="Hit points"><Input type="number" numeric value={m.hp} onChange={e => set({ hp: Math.max(1, Number(e.target.value) || 1) })} /></Field>
        <Field label="HP formula"><Input value={m.hpFormula} onChange={e => set({ hpFormula: e.target.value })} /></Field>
        <Field label="Speed"><Input value={m.speed} onChange={e => set({ speed: e.target.value })} /></Field>
        <Field label="Token art" group>
          <ImageUpload url={m.portrait ?? null} size="sm" disabled={false} busy={uploading} label={uploading ? 'Uploading…' : 'Upload'}
            onFile={async file => {
              setUploading(true);
              try { const { url } = await api.upload(file); set({ portrait: url }); } catch (e) { setErr((e as Error).message); } finally { setUploading(false); }
            }} />
        </Field>
      </Grid>
      <Box mt="4">
      <Grid columns={6} gap="sm">
        {ABILITIES.map(a => (
          <Field key={a} label={a.toUpperCase()} group>
            <NumberStepper label={a} size="sm" value={m.abilities[a as Ability]} min={1} max={30} onChange={n => set({ abilities: { ...m.abilities, [a]: n } })} />
          </Field>
        ))}
      </Grid>
      </Box>
      <Box mt="5" column gap="2">
        <Row justify="space-between" align="center"><Heading level={3} size="base">Actions</Heading>
          <Button size="sm" onClick={() => set({ actions: [...m.actions, { name: 'New action', kind: 'attack', attackBonus: 3, damage: '1d6+1', damageType: 'slashing', desc: '' }] })}><Plus size={13} /> Add</Button>
        </Row>
        {m.actions.map((a, i) => (
          <Card key={i} tone="inset" pad="3">
            <Grid columns={{ xs: 2, md: 6 }} gap="sm" align="end">
              <Field label="Name"><Input value={a.name} onChange={e => setAction(i, { name: e.target.value })} maxLength={60} /></Field>
              <Field label="Kind"><Dropdown value={a.kind} onChange={kind => setAction(i, { kind })} options={[{ value: 'attack', label: 'Attack' }, { value: 'other', label: 'Other' }]} /></Field>
              <Field label="To hit"><Input type="number" numeric value={a.attackBonus ?? 0} onChange={e => setAction(i, { attackBonus: Number(e.target.value) || 0 })} /></Field>
              <Field label="Damage"><Input numeric value={a.damage ?? ''} onChange={e => setAction(i, { damage: e.target.value })} placeholder="2d6+3" /></Field>
              <Field label="Type"><Input value={a.damageType ?? ''} onChange={e => setAction(i, { damageType: e.target.value })} /></Field>
              <Button variant="ghost" size="sm" selfEnd aria-label={`Remove action ${a.name}`} onClick={() => set({ actions: m.actions.filter((_, j) => j !== i) })}><Trash2 size={14} /></Button>
            </Grid>
          </Card>
        ))}
      </Box>
      {err && <Box mt="3"><Text size="sm" tone="enemy" role="alert">{err}</Text></Box>}
      <Box mt="5">
        <Row justify="end" gap="sm" align="stretch">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="gold" onClick={save}>Save monster</Button>
        </Row>
      </Box>
    </Dialog>
  );
}
