// SRD bestiary + custom monster creator. Cards drag onto the map; stat blocks roll on click.
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { BookOpen, Plus, Search, Skull, Trash2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { api } from '../lib/api';
import { live } from '../lib/socket';
import { ABILITIES, type Ability } from '../../../shared/rules';
import type { MonsterAction, MonsterDef } from '../../../shared/types';
import { Empty, Field, Modal, PageHeader, Panel, NumberStepper } from '../components/ui';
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
    <div className="p-5 md:p-8 max-w-7xl mx-auto">
      <PageHeader kicker="SRD compendium" title="Bestiary" actions={
        <button className="btn btn-gold" onClick={() => setCreating(true)}><Plus size={15} /> Custom monster</button>
      } />

      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)] gap-6 items-start">
        <section className="space-y-4 min-w-0" aria-label="Monster list">
          <div className="grid sm:grid-cols-[1fr_auto_auto] gap-2">
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input className="input w-full pl-9" placeholder="Search by name" value={q} onChange={e => setQ(e.target.value)} aria-label="Search monsters" />
            </div>
            <select className="input sel" value={cr} onChange={e => setCr(e.target.value)} aria-label="Challenge rating">
              {CRS.map(c => <option key={c} value={c}>{c ? `CR ${c}` : 'Any CR'}</option>)}
            </select>
            <select className="input sel" value={type} onChange={e => setType(e.target.value)} aria-label="Creature type">
              {TYPES.map(t => <option key={t} value={t}>{t ? t[0].toUpperCase() + t.slice(1) : 'Any type'}</option>)}
            </select>
          </div>
          {loading && <p className="text-sm text-muted">Loading…</p>}
          {!loading && list.length === 0 && <Empty icon={<Skull size={28} />} title="Nothing matches">Try a looser search, or create a custom monster.</Empty>}
          <ul className="grid sm:grid-cols-2 gap-2.5">
            {list.map(m => {
              const active = selected?.id === m.id;
              return (
                <li key={m.id}>
                  <button
                    draggable={gm}
                    onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(drop(m))); e.dataTransfer.effectAllowed = 'copy'; }}
                    onClick={() => setSel(m.id)} aria-pressed={active}
                    className={`w-full text-left panel p-3.5 card-lift flex items-center gap-3 ${active ? 'border-gold-deep bg-panel-2' : ''}`}>
                    <span className="h-10 w-10 rounded-full bg-[#1f1a14] border border-line grid place-items-center font-display text-gold shrink-0">{m.cr}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-parch truncate">{m.name}{m.campaignId ? <span className="chip ml-2 text-gold">custom</span> : null}</span>
                      <span className="block text-xs text-muted truncate capitalize">{m.size} {m.type.split(' (')[0]}</span><span className="block text-[11px] text-muted/80 stat-num">AC {m.ac} · {m.hp} HP</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {gm && <p className="text-xs text-muted">Drag a monster onto the map, or use Place.</p>}
        </section>

        <section className="min-w-0 lg:sticky lg:top-4" aria-label="Stat block">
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
            <Empty icon={<BookOpen size={28} />} title="Pick a monster">Its stat block appears here. Click the dice on an attack to roll it in the log.</Empty>
          )}
        </section>
      </div>

      {creating && <MonsterCreator cid={cid} onClose={() => setCreating(false)} onSaved={(m) => { setCreating(false); setSel(m.id); void reload(); }} />}
    </div>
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
    <Modal title="Create a custom monster" onClose={onClose} wide>
      <div className="grid md:grid-cols-3 gap-3">
        <Field label="Name"><input className="input" value={m.name} onChange={e => set({ name: e.target.value })} maxLength={60} /></Field>
        <Field label="Size"><select className="input sel" value={m.size} onChange={e => set({ size: e.target.value })}>{['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'].map(s => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Type"><input className="input" value={m.type} onChange={e => set({ type: e.target.value })} maxLength={60} /></Field>
        <Field label="Challenge rating"><input className="input" value={m.cr} onChange={e => set({ cr: e.target.value })} maxLength={6} /></Field>
        <Field label="Armor class"><input type="number" className="input stat-num" value={m.ac} onChange={e => set({ ac: Number(e.target.value) || 0 })} /></Field>
        <Field label="Hit points"><input type="number" className="input stat-num" value={m.hp} onChange={e => set({ hp: Math.max(1, Number(e.target.value) || 1) })} /></Field>
        <Field label="HP formula"><input className="input" value={m.hpFormula} onChange={e => set({ hpFormula: e.target.value })} /></Field>
        <Field label="Speed"><input className="input" value={m.speed} onChange={e => set({ speed: e.target.value })} /></Field>
        <Field label="Token art">
          <input type="file" accept="image/*" className="input text-xs" onChange={async e => {
            const f = e.target.files?.[0]; if (!f) return;
            try { const { url } = await api.upload(f); set({ portrait: url }); } catch (err) { setErr((err as Error).message); }
          }} />
        </Field>
      </div>
      <div className="grid grid-cols-6 gap-2 mt-4">
        {ABILITIES.map(a => (
          <Field key={a} label={a.toUpperCase()}>
            <NumberStepper label={a} size="sm" value={m.abilities[a as Ability]} min={1} max={30} onChange={n => set({ abilities: { ...m.abilities, [a]: n } })} />
          </Field>
        ))}
      </div>
      <div className="mt-5 space-y-2">
        <div className="flex items-center justify-between"><h3 className="text-base text-parch">Actions</h3>
          <button className="btn btn-sm" onClick={() => set({ actions: [...m.actions, { name: 'New action', kind: 'attack', attackBonus: 3, damage: '1d6+1', damageType: 'slashing', desc: '' }] })}><Plus size={13} /> Add</button>
        </div>
        {m.actions.map((a, i) => (
          <div key={i} className="panel-2 p-3 grid grid-cols-2 md:grid-cols-6 gap-2 items-end">
            <Field label="Name"><input className="input" value={a.name} onChange={e => setAction(i, { name: e.target.value })} maxLength={60} /></Field>
            <Field label="Kind"><select className="input sel" value={a.kind} onChange={e => setAction(i, { kind: e.target.value as 'attack' | 'other' })}><option value="attack">Attack</option><option value="other">Other</option></select></Field>
            <Field label="To hit"><input type="number" className="input stat-num" value={a.attackBonus ?? 0} onChange={e => setAction(i, { attackBonus: Number(e.target.value) || 0 })} /></Field>
            <Field label="Damage"><input className="input stat-num" value={a.damage ?? ''} onChange={e => setAction(i, { damage: e.target.value })} placeholder="2d6+3" /></Field>
            <Field label="Type"><input className="input" value={a.damageType ?? ''} onChange={e => setAction(i, { damageType: e.target.value })} /></Field>
            <button className="btn btn-ghost btn-sm justify-self-end" aria-label={`Remove action ${a.name}`} onClick={() => set({ actions: m.actions.filter((_, j) => j !== i) })}><Trash2 size={14} /></button>
          </div>
        ))}
      </div>
      {err && <p className="text-sm text-enemy mt-3" role="alert">{err}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-gold" onClick={save}>Save monster</button>
      </div>
    </Modal>
  );
}
