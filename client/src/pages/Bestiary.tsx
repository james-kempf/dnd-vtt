// SRD bestiary + custom monster creator. Cards drag onto the map; stat blocks roll on click.
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { BookOpen, Plus, Skull, Trash2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { api } from '../lib/api';
import { live } from '../lib/socket';
import { ABILITIES, type Ability } from '../../../shared/rules';
import type { MonsterAction, MonsterDef } from '../../../shared/types';
import { Avatar, Box, Button, Card, Chip, Column, Dialog, EmptyState, Field, Grid, Heading, Input, ListItem, NumberStepper, Option, Page, PageHeader, Row, SearchBar, SearchInput, Select, Text, TwoColumn } from '../ui';
import StatBlock from '../components/StatBlock';
import { DRAG_TYPE } from '../lib/rules-ui';

const TYPES = ['', 'beast', 'humanoid', 'undead', 'monstrosity', 'giant', 'construct', 'dragon', 'fiend', 'celestial', 'elemental', 'fey', 'ooze', 'plant', 'aberration'];
const CRS = ['', '0', '1/8', '1/4', '1/2', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
const SIZE_FOR: Record<string, 1 | 2 | 3> = { tiny: 1, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 3 };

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
  const [list, setList] = useState<(MonsterDef & { id: string; campaignId: number | null })[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);

  const reload = () => api.monsters(cid, q, cr, type).then(setList).catch(() => showToast('Could not load the bestiary.', 'error')).finally(() => setLoading(false));
  useEffect(() => { const t = setTimeout(() => void reload(), 180); return () => clearTimeout(t); }, [q, cr, type, cid]); // eslint-disable-line react-hooks/exhaustive-deps

  const selected = useMemo(() => list.find(m => m.id === sel) ?? list[0] ?? null, [list, sel]);
  const drop = (m: MonsterDef) => ({ kind: 'monster' as const, refId: m.id, name: m.name, portrait: m.portrait ?? null, size: SIZE_FOR[m.size.toLowerCase()] ?? 1, hp: m.hp, maxHp: m.hp });

  const place = (m: MonsterDef) => {
    if (!scene) return showToast('Open a scene on the Table first.', 'error');
    const d = drop(m);
    live.upsertToken(scene.id, { id: '', kind: 'monster', name: d.name, x: scene.mapWidth / 2 - 35, y: scene.mapHeight / 2 - 35, size: d.size, faction: 'enemy', hp: d.hp, maxHp: d.maxHp, conditions: [], portrait: d.portrait, refId: m.id, hidden: false, layer: 'token' });
    showToast(`${m.name} placed on the map.`);
  };

  return (
    <Page width="xl">
      <PageHeader kicker="SRD compendium" title="Bestiary" actions={
        <Button variant="gold" onClick={() => setCreating(true)}><Plus size={15} /> Custom monster</Button>
      } />

      <TwoColumn ratio="list">
        <Box as="section" column gap="4" minWidth0 aria-label="Monster list">
          <SearchBar>
            <SearchInput placeholder="Search by name" value={q} onChange={e => setQ(e.target.value)} aria-label="Search monsters" />
            <Select value={cr} onChange={e => setCr(e.target.value)} aria-label="Challenge rating">
              {CRS.map(c => <Option key={c} value={c}>{c ? `CR ${c}` : 'Any CR'}</Option>)}
            </Select>
            <Select value={type} onChange={e => setType(e.target.value)} aria-label="Creature type">
              {TYPES.map(t => <Option key={t} value={t}>{t ? t[0].toUpperCase() + t.slice(1) : 'Any type'}</Option>)}
            </Select>
          </SearchBar>
          {loading && <Text size="sm" tone="muted">Loading…</Text>}
          {!loading && list.length === 0 && <EmptyState icon={<Skull size={28} />} title="Nothing matches">Try a looser search, or create a custom monster.</EmptyState>}
          <Grid as="ul" columns={{ xs: 1, sm: 2 }} gap="2.5">
            {list.map(m => {
              const active = selected?.id === m.id;
              return (
                <ListItem key={m.id}>
                  <Card as="button" type="button" interactive block pad="3.5" textLeft tone={active ? 'raisedSelected' : 'raised'}
                    draggable={gm}
                    onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(drop(m))); e.dataTransfer.effectAllowed = 'copy'; }}
                    onClick={() => setSel(m.id)} aria-pressed={active}>
                    <Row as="span" gap="md" align="center">
                      <Avatar as="span" size="md" tone="line" initial={m.cr} />
                      <Column as="span" grow gap="none">
                        <Text as="span" block tone="parch" truncate>{m.name}{m.campaignId ? <Chip tone="gold" spaced>custom</Chip> : null}</Text>
                        <Text as="span" block size="xs" tone="muted" truncate capitalize>{m.size} {m.type.split(' (')[0]}</Text>
                        <Text as="span" block size="tiny" tone="faint" numeric>AC {m.ac} · {m.hp} HP</Text>
                      </Column>
                    </Row>
                  </Card>
                </ListItem>
              );
            })}
          </Grid>
          {gm && <Text size="xs" tone="muted">Drag a monster onto the map, or use Place.</Text>}
        </Box>

        <Box as="section" minWidth0 sticky aria-label="Stat block">
          {selected ? (
            <StatBlock m={selected}
              onRoll={(expr, label) => live.roll({ expression: expr, label })}
              onPlace={gm ? () => place(selected) : undefined}
              onDelete={selected.campaignId ? async () => {
                if (!confirm(`Delete ${selected.name}?`)) return;
                await api.deleteMonster(cid, selected.id);
                setSel(null); void reload();
              } : undefined} />
          ) : (
            <EmptyState icon={<BookOpen size={28} />} title="Pick a monster">Its stat block appears here. Click the dice on an attack to roll it in the log.</EmptyState>
          )}
        </Box>
      </TwoColumn>

      {creating && <MonsterCreator cid={cid} onClose={() => setCreating(false)} onSaved={(m) => { setCreating(false); setSel(m.id); void reload(); }} />}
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
        <Field label="Size"><Select value={m.size} onChange={e => set({ size: e.target.value })}>{['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'].map(s => <Option key={s}>{s}</Option>)}</Select></Field>
        <Field label="Type"><Input value={m.type} onChange={e => set({ type: e.target.value })} maxLength={60} /></Field>
        <Field label="Challenge rating"><Input value={m.cr} onChange={e => set({ cr: e.target.value })} maxLength={6} /></Field>
        <Field label="Armor class"><Input type="number" numeric value={m.ac} onChange={e => set({ ac: Number(e.target.value) || 0 })} /></Field>
        <Field label="Hit points"><Input type="number" numeric value={m.hp} onChange={e => set({ hp: Math.max(1, Number(e.target.value) || 1) })} /></Field>
        <Field label="HP formula"><Input value={m.hpFormula} onChange={e => set({ hpFormula: e.target.value })} /></Field>
        <Field label="Speed"><Input value={m.speed} onChange={e => set({ speed: e.target.value })} /></Field>
        <Field label="Token art">
          <Input type="file" accept="image/*" scale="xs" onChange={async e => {
            const f = e.target.files?.[0]; if (!f) return;
            try { const { url } = await api.upload(f); set({ portrait: url }); } catch (err) { setErr((err as Error).message); }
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
              <Field label="Kind"><Select value={a.kind} onChange={e => setAction(i, { kind: e.target.value as 'attack' | 'other' })}><Option value="attack">Attack</Option><Option value="other">Other</Option></Select></Field>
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
