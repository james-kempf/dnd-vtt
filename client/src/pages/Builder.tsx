// Step-by-step character creator: concept, abilities, proficiencies, equipment, spells, review.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Plus, Minus, X } from 'lucide-react';
import { useStore } from '../lib/store';
import { api } from '../lib/api';
import { emptyCharacter, deriveCharacter } from '../../../shared/character';
import { ABILITIES, ABILITY_NAMES, POINT_BUY_BUDGET, POINT_BUY_COST, SKILLS, STANDARD_ARRAY, type Ability, fmtMod, abilityMod } from '../../../shared/rules';
import type { CharacterData, ClassDef, RefData } from '../../../shared/types';
import { Field, NumberStepper, Panel, PageHeader } from '../components/ui';
import { classStartingItems, matchEquipment } from '../lib/rules-ui';

const STEPS = ['Concept', 'Abilities', 'Proficiencies', 'Equipment', 'Spells', 'Review'];

export default function Builder() {
  const { campaignId } = useParams();
  const cid = Number(campaignId);
  const identity = useStore(s => s.identity)!;
  const refs = useStore(s => s.refs);
  const navigate = useNavigate();
  const showToast = useStore(s => s.showToast);
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<CharacterData>(() => {
    const d = emptyCharacter();
    d.baseScores = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };
    return d;
  });
  const [method, setMethod] = useState<'standard' | 'pointbuy' | 'manual'>('standard');
  const [classPicks, setClassPicks] = useState<string[]>([]);
  const [racePicks, setRacePicks] = useState<string[]>([]);
  const [racePair, setRacePair] = useState<[Ability, Ability]>(['str', 'dex']);
  const [extraLangs, setExtraLangs] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  // Seed the default class kit once the catalogue is in (the first class is preselected).
  useEffect(() => {
    if (!refs || draft.inventory.length) return;
    const first = refs.classes.find(c => c.id === draft.className) ?? refs.classes[0];
    setDraft(d => ({ ...d, inventory: classStartingItems(first, refs.equipment) }));
  }, [refs]); // eslint-disable-line react-hooks/exhaustive-deps

  const cls = refs?.classes.find(c => c.id === draft.className) ?? refs?.classes[0];
  const race = refs?.races.find(r => r.id === draft.race);
  const bg = refs?.backgrounds.find(b => b.id === draft.background);
  const isHalfElf = draft.race === 'half-elf';

  const update = (patch: Partial<CharacterData>) => setDraft(d => ({ ...d, ...patch }));

  // Final proficiency set is rebuilt from the picks every time, so stepping back is safe.
  const finalDraft = useMemo<CharacterData>(() => {
    const skills = new Set<string>([...(bg?.skills ?? []), ...classPicks, ...racePicks]);
    const langs = new Set<string>(['Common', ...(race?.languages ?? []).filter(l => !/one extra/i.test(l))]);
    extraLangs.split(',').map(s => s.trim()).filter(Boolean).forEach(l => langs.add(l));
    const racialChoices: Partial<Record<Ability, number>> = draft.race === 'half-elf'
      ? (racePair[0] === racePair[1] ? { [racePair[0]]: 2 } : { [racePair[0]]: 1, [racePair[1]]: 1 })
      : {};
    return {
      ...draft,
      skillProfs: [...skills],
      languages: [...langs],
      toolProfs: bg?.tools ?? [],
      racialChoices,
      scoreMethod: method,
      hpCurrent: 0,
    };
  }, [draft, bg, race, classPicks, racePicks, extraLangs, racePair, method]);

  const derived = useMemo(() => (refs ? deriveCharacter({ ...finalDraft, hpCurrent: 1 }, refs) : null), [finalDraft, refs]);

  if (!refs || !derived || !cls) return <div className="p-8 text-muted">Loading rules…</div>;
  const maxHp = derived.maxHp;

  const setMethodAndScores = (m: typeof method) => {
    setMethod(m);
    if (m === 'standard') update({ baseScores: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 } });
    if (m === 'pointbuy') update({ baseScores: { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 } });
    if (m === 'manual') update({ baseScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } });
  };

  const pointsSpent = ABILITIES.reduce((n, a) => n + (POINT_BUY_COST[draft.baseScores[a]] ?? 0), 0);
  const standardValid = [...ABILITIES.map(a => draft.baseScores[a])].sort((a, b) => b - a).join() === [...STANDARD_ARRAY].join();

  const canNext = (() => {
    if (step === 0) return draft.name.trim().length > 0;
    if (step === 1) return method !== 'pointbuy' || pointsSpent <= POINT_BUY_BUDGET;
    if (step === 2) return classPicks.length === cls.skillChoices && (!isHalfElf || racePicks.length === 2);
    return true;
  })();

  const create = async () => {
    setBusy(true); setErr('');
    try {
      const data: CharacterData = { ...finalDraft, hpCurrent: maxHp };
      const rec = await api.createCharacter(cid, data, identity.name);
      showToast(`${data.name} is ready.`);
      navigate(`/c/${cid}/characters/${rec.id}`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const pickClass = (c: ClassDef) => {
    setClassPicks([]);
    setDraft(d => ({ ...d, className: c.id, slotsUsed: Array(9).fill(0), inventory: classStartingItems(c, refs.equipment) }));
  };

  return (
    <div className="p-5 md:p-8 max-w-5xl mx-auto">
      <PageHeader kicker="Character creator" title={draft.name || 'New character'} actions={
        <button className="btn btn-ghost btn-sm" onClick={() => navigate(-1)}><X size={14} /> Cancel</button>
      } />

      <ol className="flex flex-wrap gap-2 mb-6" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button onClick={() => i <= step && setStep(i)} aria-current={i === step ? 'step' : undefined}
              className={`chip py-1.5 px-3 ${i === step ? 'border-gold text-gold' : i < step ? 'text-parch' : 'text-muted'}`}>
              <span className="stat-num">{i + 1}</span> {s}
            </button>
          </li>
        ))}
      </ol>

      <Panel className="p-5 md:p-6 enter" as="section">
        {step === 0 && (
          <div className="grid md:grid-cols-2 gap-4">
            <Field label="Character name">
              <input className="input text-base" value={draft.name} onChange={e => update({ name: e.target.value })} maxLength={60} placeholder="Name your hero" aria-label="Character name" />
            </Field>
            <Field label="Level">
              <NumberStepper label="Level" value={draft.level} min={1} max={20} onChange={n => update({ level: n })} />
            </Field>
            <Field label="Race" hint={race?.traits.join(' · ')}>
              <select className="input sel" value={draft.race} onChange={e => update({ race: e.target.value })}>
                {refs.races.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </Field>
            <Field label="Class" hint={`d${cls.hitDie} hit die · saves: ${cls.saves.map(s => s.toUpperCase()).join(', ')}`}>
              <select className="input sel" value={draft.className} onChange={e => pickClass(refs.classes.find(c => c.id === e.target.value)!)}>
                {refs.classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Background" hint={bg?.feature}>
              <select className="input sel" value={draft.background} onChange={e => update({ background: e.target.value })}>
                {refs.backgrounds.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
            <Field label="Alignment">
              <input className="input" value={draft.alignment} onChange={e => update({ alignment: e.target.value })} placeholder="e.g. Chaotic good" maxLength={40} />
            </Field>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-5">
            <div role="radiogroup" aria-label="Score method" className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0d0b09] border border-line-soft max-w-lg">
              {([['standard', 'Standard array'], ['pointbuy', 'Point buy'], ['manual', 'Manual']] as const).map(([v, l]) => (
                <button key={v} role="radio" aria-checked={method === v} onClick={() => setMethodAndScores(v)}
                  className={`rounded-md py-1.5 text-sm transition-colors ${method === v ? 'bg-panel-3 text-gold' : 'text-muted hover:text-parch'}`}>{l}</button>
              ))}
            </div>
            {method === 'pointbuy' && (
              <p className={`text-sm stat-num ${pointsSpent > POINT_BUY_BUDGET ? 'text-enemy' : 'text-muted'}`}>Points spent {pointsSpent} / {POINT_BUY_BUDGET}</p>
            )}
            {method === 'standard' && !standardValid && (
              <p className="text-sm text-gold">Assign each of 15, 14, 13, 12, 10, 8 once.</p>
            )}
            <div className="grid sm:grid-cols-2 gap-3">
              {ABILITIES.map(a => {
                const base = draft.baseScores[a];
                const racial = (race?.asi[a] ?? 0) + (draft.race === 'half-elf' ? (racePair[0] === a ? 1 : 0) + (racePair[1] === a ? 1 : 0) : 0);
                const final = Math.min(20, base + racial);
                return (
                  <div key={a} className="panel-2 p-3 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-parch">{ABILITY_NAMES[a]} <span className="text-muted text-xs uppercase">{a}</span></p>
                      <p className="text-xs text-muted stat-num">{racial ? `base ${base} + ${racial} racial` : ''}</p>
                    </div>
                    {method === 'standard' && (
                      <select className="input sel w-20" value={base} aria-label={`${ABILITY_NAMES[a]} base score`} onChange={e => update({ baseScores: { ...draft.baseScores, [a]: Number(e.target.value) } })}>
                        {STANDARD_ARRAY.map(v => <option key={v} value={v}>{v}</option>)}
                      </select>
                    )}
                    {method === 'pointbuy' && (
                      <NumberStepper label={`${ABILITY_NAMES[a]} base score`} value={base} min={8} max={15} size="sm"
                        onChange={n => update({ baseScores: { ...draft.baseScores, [a]: n } })} />
                    )}
                    {method === 'manual' && (
                      <NumberStepper label={`${ABILITY_NAMES[a]} base score`} value={base} min={3} max={20} size="sm"
                        onChange={n => update({ baseScores: { ...draft.baseScores, [a]: n } })} />
                    )}
                    <div className="text-right w-14">
                      <p className="font-display text-xl stat-num text-parch leading-none">{final}</p>
                      <p className="text-xs text-gold stat-num">{fmtMod(abilityMod(final))}</p>
                    </div>
                  </div>
                );
              })}
            </div>
            {isHalfElf && (
              <div className="panel-2 p-4 space-y-2">
                <p className="label">Half-elf: +1 to two abilities other than Charisma</p>
                <div className="flex gap-3">
                  {[0, 1].map(i => (
                    <select key={i} className="input sel" value={racePair[i]} aria-label={`Racial bonus ${i + 1}`}
                      onChange={e => { const p = [...racePair] as [Ability, Ability]; p[i] = e.target.value as Ability; setRacePair(p); }}>
                      {ABILITIES.filter(a => a !== 'cha').map(a => <option key={a} value={a}>{ABILITY_NAMES[a]}</option>)}
                    </select>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-6">
            <div>
              <p className="label mb-2">Class skills · choose {cls.skillChoices}</p>
              <div className="flex flex-wrap gap-1.5">
                {SKILLS.filter(s => cls.skills.includes(s.id)).map(s => {
                  const on = classPicks.includes(s.id);
                  const locked = !on && classPicks.length >= cls.skillChoices;
                  return (
                    <button key={s.id} aria-pressed={on} disabled={locked} onClick={() => setClassPicks(p => on ? p.filter(x => x !== s.id) : [...p, s.id])}
                      className={`chip py-1 transition-colors ${on ? 'border-gold text-gold bg-[#211c14]' : 'hover:text-parch'} disabled:opacity-40`}>{s.name}</button>
                  );
                })}
              </div>
              <p className="text-xs text-muted mt-2 stat-num">{classPicks.length} / {cls.skillChoices} chosen</p>
            </div>
            {bg && (
              <div>
                <p className="label mb-2">From background · {bg.name}</p>
                <div className="flex flex-wrap gap-1.5">{bg.skills.map(s => <span key={s} className="chip text-gold border-gold-deep">{SKILLS.find(x => x.id === s)?.name ?? s}</span>)}</div>
              </div>
            )}
            {isHalfElf && (
              <div>
                <p className="label mb-2">Half-elf · choose two more skills · {racePicks.length}/2</p>
                <div className="flex flex-wrap gap-1.5">
                  {SKILLS.filter(s => !bg?.skills.includes(s.id) && !classPicks.includes(s.id)).map(s => {
                    const on = racePicks.includes(s.id);
                    const locked = !on && racePicks.length >= 2;
                    return (
                      <button key={s.id} aria-pressed={on} disabled={locked} onClick={() => setRacePicks(p => on ? p.filter(x => x !== s.id) : [...p, s.id])}
                        className={`chip py-1 transition-colors ${on ? 'border-gold text-gold bg-[#211c14]' : 'hover:text-parch'} disabled:opacity-40`}>{s.name}</button>
                    );
                  })}
                </div>
              </div>
            )}
            <Field label="Extra languages" hint="Comma-separated, e.g. Elvish, Dwarvish. Your background and race grant the rest.">
              <input className="input" value={extraLangs} onChange={e => setExtraLangs(e.target.value)} placeholder="Elvish, Thieves' Cant" maxLength={120} />
            </Field>
            <p className="text-xs text-muted">Tools from background: {bg?.tools.join(', ') || 'none'}. Languages: {finalDraft.languages.join(', ')}.</p>
          </div>
        )}

        {step === 3 && (
          <EquipmentStep draft={draft} update={update} refs={refs} cls={cls} />
        )}

        {step === 4 && (
          <SpellStep draft={draft} update={update} refs={refs} cls={cls} />
        )}

        {step === 5 && (
          <div className="space-y-5">
            <div className="grid sm:grid-cols-4 gap-3">
              <Mini label="HP" value={String(maxHp)} />
              <Mini label="AC" value={String(derived.ac)} hint={derived.acSource} />
              <Mini label="Initiative" value={fmtMod(derived.initiative)} />
              <Mini label="Speed" value={`${derived.speed} ft`} />
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="panel-2 p-4">
                <p className="label mb-2">Abilities</p>
                <div className="grid grid-cols-3 gap-2 text-center">
                  {ABILITIES.map(a => (
                    <div key={a}><p className="text-[11px] uppercase text-muted">{a}</p><p className="font-display text-lg stat-num leading-tight">{derived.scores[a]}</p><p className="text-xs text-gold stat-num">{fmtMod(derived.mods[a])}</p></div>
                  ))}
                </div>
              </div>
              <div className="panel-2 p-4 text-sm space-y-1">
                <p><span className="text-muted">Race</span> {race?.name} · <span className="text-muted">Class</span> {cls.name} {draft.level} · <span className="text-muted">Background</span> {bg?.name}</p>
                <p><span className="text-muted">Saves</span> {cls.saves.map(s => s.toUpperCase()).join(', ')}</p>
                <p><span className="text-muted">Skills</span> {finalDraft.skillProfs.map(s => SKILLS.find(x => x.id === s)?.name ?? s).join(', ')}</p>
                <p><span className="text-muted">Passive Perception</span> {derived.passivePerception}</p>
                <p><span className="text-muted">Carrying</span> {derived.weight} lb of {derived.carryCapacity} lb</p>
              </div>
            </div>
            {err && <p className="text-sm text-enemy" role="alert">{err}</p>}
            <p className="text-xs text-muted">Hit points use the average for each level after first. You can roll them on the sheet.</p>
          </div>
        )}
      </Panel>

      <div className="mt-5 flex items-center justify-between gap-3">
        <button className="btn" onClick={() => setStep(s => Math.max(0, s - 1))} disabled={step === 0}><ArrowLeft size={15} /> Back</button>
        {step < STEPS.length - 1 ? (
          <button className="btn btn-gold" onClick={() => setStep(s => s + 1)} disabled={!canNext}>Next <ArrowRight size={15} /></button>
        ) : (
          <button className="btn btn-gold" onClick={create} disabled={busy || !draft.name.trim()}><Check size={15} /> {busy ? 'Creating…' : 'Create character'}</button>
        )}
      </div>
    </div>
  );
}

function Mini({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="panel-2 p-3 text-center">
      <p className="label">{label}</p>
      <p className="font-display text-2xl stat-num text-parch">{value}</p>
      {hint && <p className="text-[11px] text-muted truncate">{hint}</p>}
    </div>
  );
}

function EquipmentStep({ draft, update, refs, cls }: { draft: CharacterData; update: (p: Partial<CharacterData>) => void; refs: RefData; cls: ClassDef }) {
  const [pick, setPick] = useState('');
  const inv = draft.inventory;
  const setInv = (next: typeof inv) => update({ inventory: next });
  const catalogue = [
    ...refs.equipment.weapons.map(w => ({ id: `weapon:${w.id}`, name: w.name })),
    ...refs.equipment.armor.map(a => ({ id: `armor:${a.id}`, name: a.name })),
    ...refs.equipment.gear.map(g => ({ id: `gear:${g.id}`, name: g.name })),
  ].sort((a, b) => a.name.localeCompare(b.name));

  const add = () => {
    if (!pick) return;
    const [, id] = pick.split(':');
    const item = matchEquipment(refs.equipment.weapons.find(w => w.id === id)?.name ?? refs.equipment.armor.find(a => a.id === id)?.name ?? refs.equipment.gear.find(g => g.id === id)?.name ?? id, refs.equipment);
    setInv([...inv, item]);
    setPick('');
  };

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted">Starting kit for a {cls.name.toLowerCase()}. Toggle what you wear and wield; add anything else from the catalogue.</p>
      <ul className="space-y-2">
        {inv.map((it, i) => (
          <li key={it.uid} className="panel-2 p-3 flex items-center gap-3">
            <input type="checkbox" checked={it.equipped} disabled={it.kind !== 'weapon' && it.kind !== 'armor'} onChange={e => setInv(inv.map((x, j) => j === i ? { ...x, equipped: e.target.checked } : x))} aria-label={`Equip ${it.name}`} />
            <span className="flex-1 text-sm text-parch">{it.name} <span className="text-muted text-xs">· {it.kind}</span></span>
            <NumberStepper label={`Quantity of ${it.name}`} value={it.qty} min={1} max={99} size="sm" onChange={n => setInv(inv.map((x, j) => j === i ? { ...x, qty: n } : x))} />
            <button className="btn btn-ghost btn-sm" aria-label={`Remove ${it.name}`} onClick={() => setInv(inv.filter((_, j) => j !== i))}><Minus size={14} /></button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <select className="input sel flex-1" value={pick} onChange={e => setPick(e.target.value)} aria-label="Add from catalogue">
          <option value="">Add from the catalogue…</option>
          {catalogue.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button className="btn" onClick={add} disabled={!pick}><Plus size={14} /> Add</button>
      </div>
    </div>
  );
}

function SpellStep({ draft, update, refs, cls }: { draft: CharacterData; update: (p: Partial<CharacterData>) => void; refs: RefData; cls: ClassDef }) {
  const [q, setQ] = useState('');
  if (cls.caster === 'none') {
    return <p className="text-sm text-muted">The {cls.name.toLowerCase()} does not cast spells at level one. Nothing to choose here.</p>;
  }
  const list = refs.spells
    .filter(s => s.classes.includes(cls.id))
    .filter(s => s.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  const known = new Set(draft.spellsKnown);
  const toggle = (id: string) => {
    const next = new Set(draft.spellsKnown);
    next.has(id) ? next.delete(id) : next.add(id);
    update({ spellsKnown: [...next], spellsPrepared: [...next] });
  };
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Pick the spells {cls.name.toLowerCase()}s start with. Your sheet lets you change them later. {known.size} chosen.</p>
      <input className="input" placeholder="Filter spells…" value={q} onChange={e => setQ(e.target.value)} aria-label="Filter spells" />
      <ul className="grid sm:grid-cols-2 gap-2 max-h-[52vh] overflow-auto pr-1">
        {list.map(s => (
          <li key={s.id}>
            <button aria-pressed={known.has(s.id)} onClick={() => toggle(s.id)}
              className={`w-full text-left panel-2 p-3 transition-colors ${known.has(s.id) ? 'border-gold-deep' : 'hover:border-line'}`}>
              <span className="flex items-center gap-2"><span className="text-parch text-sm flex-1">{s.name}</span>
                <span className="text-xs text-muted">{s.level === 0 ? 'cantrip' : `level ${s.level}`}</span></span>
              <span className="text-xs text-muted block mt-0.5">{s.school} · {s.castingTime}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
