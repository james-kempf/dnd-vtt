// The interactive character sheet. Every number is derived (shared/character.ts); every roll
// goes through the server; every edit autosaves over the socket. Non-owners get a read-only view.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BedDouble, Coffee, Dices, Heart, Plus, Search, Shield, Sparkles, Swords, Trash2, Upload, X, Zap, ChevronLeft, AppWindow, PanelRight } from 'lucide-react';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import { api } from '../lib/api';
import { deriveCharacter } from '../../../shared/character';
import { ABILITIES, ABILITY_NAMES, SKILLS, fmtMod, type Ability } from '../../../shared/rules';
import type { CharacterData, Derived, SpellDef } from '../../../shared/types';
import { roll as rollDice } from '../../../shared/dice';
import { Chip, Empty, Field, NumberStepper, Panel } from '../components/ui';
import { characterDrop, matchEquipment, uid } from '../lib/rules-ui';
import { popOutSheet } from '../lib/windows';

type Mode = 'normal' | 'advantage' | 'disadvantage';

export default function Sheet({ charId, variant = 'page' }: { charId?: number; variant?: 'page' | 'dock' | 'window' }) {
  const params = useParams();
  const campaignStoreId = useStore(s => s.campaign?.id);
  const cid = Number(params.campaignId ?? campaignStoreId);
  const id = Number(charId ?? params.charId);
  const openSheetInDock = useStore(s => s.openSheetInDock);
  const identity = useStore(s => s.identity)!;
  const refs = useStore(s => s.refs);
  const characters = useStore(s => s.characters);
  const scene = useStore(s => s.scene);
  const showToast = useStore(s => s.showToast);
  const navigate = useNavigate();
  const rec = characters.find(c => c.id === id);
  const gm = identity.role === 'gm';
  const canEdit = !!rec && (gm || rec.owner === identity.name);

  const [draft, setDraft] = useState<CharacterData | null>(rec?.data ?? null);
  const [mode, setMode] = useState<Mode>('normal');
  const dirty = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  // Adopt server state unless the user is mid-edit.
  useEffect(() => {
    if (rec && !dirty.current) setDraft(rec.data);
  }, [rec?.updatedAt, rec?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = (next: CharacterData) => {
    setDraft(next);
    dirty.current = true;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      live.saveCharacter(id, next);
      dirty.current = false;
    }, 350);
  };
  const patch = (p: Partial<CharacterData>) => draft && commit({ ...draft, ...p });

  if (!refs) return <div className="p-8 text-muted">Loading rules…</div>;
  if (!rec || !draft) {
    return (
      <div className="p-8">
        <Empty icon={<Search size={28} />} title="Character not found">It may have been deleted.</Empty>
        <div className="text-center mt-4"><Link className="btn" to={`/c/${cid}/characters`}><ChevronLeft size={14} /> Back to the roster</Link></div>
      </div>
    );
  }

  const d: Derived = deriveCharacter(draft, refs);
  const cls = refs.classes.find(c => c.id === draft.className) ?? refs.classes[0];
  const race = refs.races.find(r => r.id === draft.race);
  const roll = (expression: string, label: string, mm: Mode = mode) => live.roll({ expression, label, mode: mm });
  const check = (ab: Ability, label?: string) => roll(`1d20${fmtSigned(d.mods[ab])}`, label ?? `${ABILITY_NAMES[ab]} check`);
  const save = (ab: Ability) => roll(`1d20${fmtSigned(d.saves[ab].value)}`, `${ABILITY_NAMES[ab]} save`);
  const skill = (sid: string) => {
    const s = SKILLS.find(x => x.id === sid)!;
    roll(`1d20${fmtSigned(d.skills[sid].value)}`, `${s.name} (${s.ability.toUpperCase()})`);
  };

  const dropTheTable = () => {
    if (!scene) return showToast('Open a scene on the Table first.', 'error');
    const p = characterDrop(rec, refs);
    live.upsertToken(scene.id, { id: '', kind: 'pc', name: p.name, x: scene.mapWidth / 2 - 35, y: scene.mapHeight / 2 - 35, size: 1, faction: 'ally', hp: p.hp, maxHp: p.maxHp, conditions: [], portrait: p.portrait, refId: p.refId, hidden: false, layer: 'token' });
    showToast(`${p.name} placed on the map.`);
  };

  const hpCap = d.maxHp;
  const setHp = (n: number) => patch({ hpCurrent: Math.max(0, Math.min(hpCap, n)) });

  // ---- rests ------------------------------------------------------------------------
  const longRest = () => {
    const recover = Math.max(1, Math.floor(draft.level / 2));
    patch({
      hpCurrent: d.maxHp, hpTemp: 0, hitDiceUsed: Math.max(0, draft.hitDiceUsed - recover),
      slotsUsed: Array(9).fill(0), exhaustion: Math.max(0, draft.exhaustion - 1),
      deathSaves: { successes: 0, failures: 0 }, conditions: draft.conditions.filter(c => c !== 'unconscious'),
    });
    showToast(`${draft.name || 'The hero'} takes a long rest.`);
  };
  const shortRest = (spend: number) => {
    let healed = 0;
    let used = draft.hitDiceUsed;
    for (let i = 0; i < spend; i++) {
      if (used >= draft.level) break;
      const r = rollDice(`1d${d.hitDice.die}${fmtSigned(d.mods.con)}`);
      healed += Math.max(1, r.total);
      used += 1;
    }
    // Warlock pact magic comes back on a short rest; other slots do not.
    const slotsUsed = cls.caster === 'pact' ? Array(9).fill(0) : draft.slotsUsed;
    patch({ hpCurrent: Math.min(d.maxHp, draft.hpCurrent + healed), hitDiceUsed: used, slotsUsed });
    showToast(`Short rest: healed ${healed}.`);
  };

  // ---- inventory ----------------------------------------------------------------------
  const inv = draft.inventory;
  const setInv = (next: typeof inv) => patch({ inventory: next });
  const addFromCatalogue = (kind: 'weapon' | 'armor' | 'gear', refId: string) => {
    const name = (kind === 'weapon' ? refs.equipment.weapons : kind === 'armor' ? refs.equipment.armor : refs.equipment.gear).find(x => x.id === refId)?.name ?? refId;
    setInv([...inv, matchEquipment(name, refs.equipment)]);
  };

  // ---- spells -------------------------------------------------------------------------
  const knownSpells = draft.spellsKnown.map(id => refs.spells.find(s => s.id === id)).filter((s): s is SpellDef => !!s);
  const slots = d.spellcasting?.slots ?? [];
  const slotsLeft = d.spellcasting?.slotsLeft ?? [];
  const castSpell = (s: SpellDef, level: number) => {
    if (s.level === 0) return;
    const idx = level - 1;
    if ((draft.slotsUsed[idx] ?? 0) >= (slots[idx] ?? 0)) return showToast(`No level ${level} slots left.`, 'error');
    const used = [...draft.slotsUsed]; used[idx] = (used[idx] ?? 0) + 1;
    patch({ slotsUsed: used });
  };

  return (
    <div className="@container min-w-0">
      {variant !== 'window' && (
        <div className="flex flex-wrap items-center gap-2 px-4 md:px-6 pt-4 max-w-7xl mx-auto">
          {variant === 'page' && <Link className="btn btn-sm" to={`/c/${cid}/characters`}><ChevronLeft size={14} /> Roster</Link>}
          <div className="ml-auto flex flex-wrap gap-2">
            {variant === 'page' && <button className="btn btn-sm" onClick={() => openSheetInDock(id)}><PanelRight size={14} /> Open to the side</button>}
            <button className="btn btn-sm" onClick={() => popOutSheet(cid, id)}><AppWindow size={14} /> Pop out</button>
            {variant === 'dock' && <button className="btn btn-ghost btn-sm" aria-label="Close sheet panel" onClick={() => openSheetInDock(null)}><X size={14} /></button>}
          </div>
        </div>
      )}
    <fieldset disabled={!canEdit} className="p-4 md:p-6 max-w-7xl mx-auto grid gap-5 @4xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] min-w-0 enter" aria-label={`${draft.name} sheet`}>
      {/* ---------- Left column: identity, vitals, abilities, skills ---------- */}
      <div className="space-y-5 min-w-0">
        <Panel className="p-4 md:p-5 flex flex-col sm:flex-row gap-4" as="section">
          <Portrait url={draft.portrait} disabled={!canEdit} onChange={url => patch({ portrait: url })} />
          <div className="flex-1 min-w-0 space-y-2">
            <input className="input font-display text-xl w-full bg-transparent border-transparent px-0 focus:bg-[#100e0c] focus:px-2" value={draft.name} onChange={e => patch({ name: e.target.value })} aria-label="Character name" maxLength={60} />
            <p className="text-sm text-muted capitalize">{draft.race} · {cls.name} {draft.level} · {refs.backgrounds.find(b => b.id === draft.background)?.name}</p>
            <div className="flex flex-wrap gap-2 items-center">
              <Field label="Level"><NumberStepper label="Level" size="sm" value={draft.level} min={1} max={20} onChange={n => patch({ level: n })} /></Field>
              <Field label="XP"><input type="number" className="input w-24 stat-num" value={draft.xp} min={0} onChange={e => patch({ xp: Math.max(0, Number(e.target.value) || 0) })} aria-label="Experience points" /></Field>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button className="btn btn-sm" onClick={dropTheTable} disabled={!scene}><Sparkles size={13} /> Place on map</button>
              <label className="chip cursor-pointer">
                <input type="checkbox" checked={draft.inspiration} onChange={e => patch({ inspiration: e.target.checked })} /> Inspiration
              </label>
            </div>
          </div>
        </Panel>

        {/* Vitals */}
        <Panel className="p-4 md:p-5 space-y-4" as="section">
          <div className="grid grid-cols-2 gap-3">
            <Vital label="Armor class" value={String(d.ac)} sub={d.acSource} icon={<Shield size={14} />} />
            <Vital label="Initiative" value={fmtMod(d.initiative)} onClick={() => roll(`1d20${fmtSigned(d.initiative)}`, 'Initiative')} />
            <Vital label="Speed" value={`${d.speed} ft`} />
            <Vital label="Proficiency" value={fmtMod(d.prof)} />
          </div>
          <div className="panel-2 p-3 sm:p-4">
            <div className="flex items-center gap-3 flex-wrap">
              <Heart size={16} className="text-enemy" />
              <span className="label">Hit points</span>
              <span className="ml-auto font-display text-2xl stat-num"><span className={draft.hpCurrent <= d.maxHp / 4 ? 'text-enemy' : 'text-parch'}>{draft.hpCurrent}</span><span className="text-muted text-base"> / {d.maxHp}</span></span>
            </div>
            <div className="h-2 rounded-full bg-[#120f0c] mt-3 overflow-hidden border border-line-soft" aria-hidden>
              <div className="h-full transition-[width] duration-300" style={{ width: `${Math.max(0, Math.min(100, (draft.hpCurrent / d.maxHp) * 100))}%`, background: draft.hpCurrent / d.maxHp > 0.5 ? '#5fb486' : draft.hpCurrent / d.maxHp > 0.25 ? '#d1ad63' : '#d35a52' }} />
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-3">
              <NumberStepper label="Current HP" value={draft.hpCurrent} min={0} max={d.maxHp} onChange={setHp} />
              <label className="flex items-center gap-2 text-xs text-muted">Temp
                <input type="number" className="input w-16 stat-num" min={0} value={draft.hpTemp} onChange={e => patch({ hpTemp: Math.max(0, Number(e.target.value) || 0) })} aria-label="Temporary hit points" />
              </label>
            </div>
            {draft.hpCurrent === 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-muted">
                <span className="label">Death saves</span>
                <span className="flex gap-1">{[0, 1, 2].map(i => <input key={`s${i}`} type="checkbox" aria-label={`Success ${i + 1}`} checked={draft.deathSaves.successes > i} onChange={e => patch({ deathSaves: { ...draft.deathSaves, successes: e.target.checked ? i + 1 : i } })} />)}</span>
                <span className="flex gap-1">{[0, 1, 2].map(i => <input key={`f${i}`} type="checkbox" aria-label={`Failure ${i + 1}`} checked={draft.deathSaves.failures > i} onChange={e => patch({ deathSaves: { ...draft.deathSaves, failures: e.target.checked ? i + 1 : i } })} />)}</span>
                <button className="btn btn-ghost btn-sm" onClick={() => roll('1d20', 'Death save')}><Dices size={13} /> Roll</button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2 items-center">
            <span className="label mr-1">Hit dice</span>
            <span className="chip stat-num">{d.hitDice.remaining} / {d.hitDice.total} d{d.hitDice.die}</span>
            <button className="btn btn-sm" onClick={() => shortRest(1)} disabled={d.hitDice.remaining < 1}><Coffee size={13} /> Short rest</button>
            <button className="btn btn-sm" onClick={longRest}><BedDouble size={13} /> Long rest</button>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Conditions">
            {refs.conditions.map(c => {
              const on = draft.conditions.includes(c.id);
              return <button key={c.id} aria-pressed={on} title={c.description} onClick={() => patch({ conditions: on ? draft.conditions.filter(x => x !== c.id) : [...draft.conditions, c.id] })}
                className={`chip transition-colors ${on ? 'border-gold text-gold bg-[#211c14]' : 'hover:text-parch'}`}>{c.name}</button>;
            })}
            <label className="chip">Exhaustion <input type="number" min={0} max={6} className="input w-12 ml-1 px-1 py-0 text-xs" value={draft.exhaustion} onChange={e => patch({ exhaustion: Math.min(6, Math.max(0, Number(e.target.value) || 0)) })} aria-label="Exhaustion level" /></label>
          </div>
        </Panel>

        {/* Abilities */}
        <Panel className="p-4 md:p-5" as="section">
          <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
            <h2 className="text-lg text-parch">Abilities</h2>
            <RollMode mode={mode} onChange={setMode} />
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {ABILITIES.map(a => (
              <div key={a} className="panel-2 p-2 text-center">
                <p className="label">{a}</p>
                <button className="font-display text-2xl stat-num text-parch hover:text-gold transition-colors" onClick={() => check(a)} aria-label={`${ABILITY_NAMES[a]} check ${fmtMod(d.mods[a])}`}>{fmtMod(d.mods[a])}</button>
                <p className="text-xs text-muted stat-num">{d.scores[a]}</p>
                <button className="btn btn-ghost btn-sm !px-1 !py-0 text-[11px] mt-0.5" onClick={() => save(a)} aria-label={`${ABILITY_NAMES[a]} saving throw`}>save {fmtMod(d.saves[a].value)}</button>
              </div>
            ))}
          </div>
          <div className="grid sm:grid-cols-2 gap-x-6 gap-y-1 mt-4 text-sm">
            <div className="space-y-1">
              <p className="label mb-1">Saving throws</p>
              {ABILITIES.map(a => (
                <div key={a} className="flex items-center gap-2">
                  <span className={`h-3.5 w-3.5 rounded-full border grid place-items-center ${d.saves[a].proficient ? 'border-gold' : 'border-line'}`} aria-label={`${ABILITY_NAMES[a]} save ${d.saves[a].proficient ? 'proficient' : 'not proficient'}`}>
                    {d.saves[a].proficient && <span className="h-1.5 w-1.5 rounded-full bg-gold" />}
                  </span>
                  <button className="flex-1 text-left hover:text-gold" onClick={() => save(a)}>{ABILITY_NAMES[a]}</button>
                  <span className="stat-num">{fmtMod(d.saves[a].value)}</span>
                </div>
              ))}
            </div>
            <div>
              <p className="label mb-1">Skills · click a dot to toggle proficiency</p>
              <ul className="grid grid-cols-1 gap-0.5 max-h-[300px] overflow-auto pr-1">
                {SKILLS.map(s => {
                  const v = d.skills[s.id];
                  return (
                    <li key={s.id} className="flex items-center gap-2">
                      <button className={`h-3.5 w-3.5 shrink-0 rounded-full border grid place-items-center ${v.proficient ? 'border-gold' : 'border-line'}`}
                        aria-pressed={v.proficient} aria-label={`${s.name} proficiency`}
                        onClick={() => {
                          const profs = new Set(draft.skillProfs);
                          v.proficient ? profs.delete(s.id) : profs.add(s.id);
                          patch({ skillProfs: [...profs], skillExpertise: draft.skillExpertise.filter(x => x !== s.id || profs.has(s.id)) });
                        }}>
                        {v.proficient && <span className={`h-1.5 w-1.5 rounded-full ${v.expertise ? 'bg-gold' : 'bg-gold-deep'}`} />}
                      </button>
                      <button className="flex-1 text-left hover:text-gold text-parch/90 truncate" onClick={() => skill(s.id)}>{s.name} <span className="text-muted text-xs">({s.ability.toUpperCase()})</span></button>
                      {v.proficient && (
                        <button className="text-[10px] text-muted hover:text-gold uppercase tracking-wider" aria-pressed={v.expertise} onClick={() => {
                          const ex = new Set(draft.skillExpertise);
                          v.expertise ? ex.delete(s.id) : ex.add(s.id);
                          patch({ skillExpertise: [...ex] });
                        }}>{v.expertise ? 'exp' : 'x2'}</button>
                      )}
                      <span className="stat-num w-8 text-right">{fmtMod(v.value)}</span>
                    </li>
                  );
                })}
              </ul>
              <p className="text-xs text-muted mt-2">Passive Perception {d.passivePerception}</p>
            </div>
          </div>
        </Panel>

        {/* Personality & notes */}
        <Panel className="p-4 md:p-5 space-y-3" as="section">
          <h2 className="text-lg text-parch">Personality</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            {(['traits', 'ideals', 'bonds', 'flaws'] as const).map(k => (
              <Field key={k} label={k}>
                <textarea className="input min-h-16 resize-y" value={draft.personality[k]} onChange={e => patch({ personality: { ...draft.personality, [k]: e.target.value } })} maxLength={600} />
              </Field>
            ))}
          </div>
          <Field label="Notes">
            <textarea className="input min-h-24 resize-y" value={draft.notes} onChange={e => patch({ notes: e.target.value })} maxLength={4000} />
          </Field>
          <details className="text-sm text-muted">
            <summary className="cursor-pointer hover:text-parch">Features and traits</summary>
            <ul className="mt-2 space-y-1 list-disc pl-5">
              {cls.features.map(f => <li key={f}>{f}</li>)}
              {race?.traits.map(t => <li key={t}>{race.name}: {t}</li>)}
              {refs.backgrounds.find(b => b.id === draft.background) && <li>Background: {refs.backgrounds.find(b => b.id === draft.background)!.feature}</li>}
            </ul>
          </details>
        </Panel>
      </div>

      {/* ---------- Right column: combat, spells, inventory ---------- */}
      <div className="space-y-5 min-w-0">
        <Panel className="p-4 md:p-5" as="section">
          <h2 className="text-lg text-parch mb-3 flex items-center gap-2"><Swords size={17} className="text-gold" /> Attacks</h2>
          {d.attacks.length === 0 && <p className="text-sm text-muted">Equip a weapon to attack with it.</p>}
          <ul className="space-y-2">
            {d.attacks.map(a => (
              <li key={a.id} className="panel-2 p-3 flex flex-wrap items-center gap-2">
                <span className="flex-1 min-w-[8rem]"><span className="text-parch">{a.name}</span> <span className="text-xs text-muted">· {a.range}{a.finesse ? ' · finesse' : ''}</span></span>
                <button className="btn btn-sm" onClick={() => roll(`1d20${fmtSigned(a.bonus)}`, `${a.name} attack`)} aria-label={`${a.name} attack ${fmtMod(a.bonus)}`}>To hit {fmtMod(a.bonus)}</button>
                <button className="btn btn-sm btn-gold" onClick={() => roll(a.damage, `${a.name} damage (${a.damageType})`)} aria-label={`${a.name} damage ${a.damage}`}>{a.damage} {a.damageType}</button>
              </li>
            ))}
          </ul>
        </Panel>

        {d.spellcasting && (
          <Panel className="p-4 md:p-5 space-y-4" as="section">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-lg text-parch flex items-center gap-2"><Sparkles size={17} className="text-gold" /> Spells</h2>
              <div className="flex gap-2 text-sm">
                <Chip tone="gold">Attack {fmtMod(d.spellcasting.attack)}</Chip>
                <Chip tone="gold">DC {d.spellcasting.saveDc}</Chip>
                <Chip>{d.spellcasting.ability.toUpperCase()}</Chip>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Spell slots">
              {slots.map((max, i) => max > 0 && (
                <div key={i} className="panel-2 p-2 text-center">
                  <p className="text-[10px] text-muted uppercase">L{i + 1}</p>
                  <div className="flex flex-wrap justify-center gap-0.5 mt-1">
                    {Array.from({ length: max }).map((_, k) => {
                      const used = k < (draft.slotsUsed[i] ?? 0);
                      return <button key={k} aria-pressed={used} aria-label={`Level ${i + 1} slot ${k + 1} ${used ? 'used' : 'available'}`}
                        onClick={() => { const u = [...draft.slotsUsed]; u[i] = used ? k : k + 1; patch({ slotsUsed: u }); }}
                        className={`h-3.5 w-3.5 rounded-sm border ${used ? 'bg-[#120f0c] border-line' : 'bg-gold border-gold-deep'} transition-colors`} />;
                    })}
                  </div>
                  <p className="text-[10px] text-muted stat-num mt-0.5">{slotsLeft[i]}/{max}</p>
                </div>
              ))}
            </div>
            <SpellPicker known={draft.spellsKnown} classId={cls.id} allSpells={refs.spells} onChange={ids => patch({ spellsKnown: ids, spellsPrepared: ids })} />
            <ul className="space-y-2">
              {knownSpells.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)).map(s => (
                <SpellRow key={s.id} spell={s} mod={d.spellcasting!.attack} dc={d.spellcasting!.saveDc} slotsLeft={slotsLeft}
                  onCast={(lvl) => castSpell(s, lvl)} onRoll={(expr, label) => roll(expr, label)}
                  onRemove={() => patch({ spellsKnown: draft.spellsKnown.filter(x => x !== s.id), spellsPrepared: draft.spellsPrepared.filter(x => x !== s.id) })}
                  prepared={draft.spellsPrepared.includes(s.id)}
                  onPrepare={() => patch({ spellsPrepared: draft.spellsPrepared.includes(s.id) ? draft.spellsPrepared.filter(x => x !== s.id) : [...draft.spellsPrepared, s.id] })} />
              ))}
            </ul>
          </Panel>
        )}

        <Panel className="p-4 md:p-5 space-y-4" as="section">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-lg text-parch">Inventory</h2>
            <span className={`chip stat-num ${d.encumbrance !== 'none' ? 'text-enemy border-[#5a2c28]' : ''}`}>{d.weight} / {d.carryCapacity} lb{d.encumbrance !== 'none' ? ` · ${d.encumbrance}` : ''}</span>
          </div>
          <div className="grid grid-cols-5 gap-2" role="group" aria-label="Currency">
            {(['cp', 'sp', 'ep', 'gp', 'pp'] as const).map(k => (
              <label key={k} className="panel-2 p-2 text-center">
                <span className="label block">{k}</span>
                <input type="number" min={0} className="input w-full text-center stat-num px-1 mt-1" value={draft.currency[k]} onChange={e => patch({ currency: { ...draft.currency, [k]: Math.max(0, Number(e.target.value) || 0) } })} aria-label={k.toUpperCase()} />
              </label>
            ))}
          </div>
          <ul className="space-y-1.5">
            {inv.length === 0 && <li className="text-sm text-muted">Empty pack.</li>}
            {inv.map((it, i) => (
              <li key={it.uid} className="panel-2 px-3 py-2 flex items-center gap-3 text-sm">
                {(it.kind === 'weapon' || it.kind === 'armor') && (
                  <button className={`chip ${it.equipped ? 'text-gold border-gold-deep' : ''}`} aria-pressed={it.equipped} onClick={() => setInv(inv.map((x, j) => j === i ? { ...x, equipped: !x.equipped } : x))}>{it.equipped ? 'equipped' : 'stowed'}</button>
                )}
                <span className="flex-1 truncate text-parch">{it.name}</span>
                <span className="text-xs text-muted stat-num">{(it.weight * it.qty).toFixed(1)} lb</span>
                <NumberStepper label={`Quantity of ${it.name}`} size="sm" value={it.qty} min={1} max={99} onChange={n => setInv(inv.map((x, j) => j === i ? { ...x, qty: n } : x))} />
                <button className="btn btn-ghost btn-sm" aria-label={`Drop ${it.name}`} onClick={() => setInv(inv.filter((_, j) => j !== i))}><Trash2 size={13} /></button>
              </li>
            ))}
          </ul>
          <AddItem onAdd={addFromCatalogue} onCustom={(name) => setInv([...inv, { uid: uid(), name, kind: 'custom', qty: 1, weight: 0, equipped: false }])} refs={refs} />
        </Panel>
      </div>
    </fieldset>
    </div>
  );
}

// ------------------------------------------------------------------------------------
function fmtSigned(n: number) { return n >= 0 ? `+${n}` : `${n}`; }

function Vital({ label, value, sub, icon, onClick }: { label: string; value: string; sub?: string; icon?: React.ReactNode; onClick?: () => void }) {
  const inner = (
    <>
      <p className="label flex items-center gap-1">{icon}{label}</p>
      <p className="font-display text-2xl stat-num text-parch">{value}</p>
      {sub && <p className="text-[11px] text-muted truncate">{sub}</p>}
    </>
  );
  return onClick ? <button className="panel-2 p-3 text-left card-lift" onClick={onClick}>{inner}</button> : <div className="panel-2 p-3">{inner}</div>;
}

function RollMode({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  return (
    <div className="inline-grid grid-cols-3 gap-0.5 p-0.5 rounded-lg bg-[#0d0b09] border border-line-soft" role="radiogroup" aria-label="Roll mode for checks">
      {(['normal', 'advantage', 'disadvantage'] as Mode[]).map(m => (
        <button key={m} role="radio" aria-checked={mode === m} onClick={() => onChange(m)} className={`rounded-md px-2 py-1 text-[11px] capitalize ${mode === m ? 'bg-panel-3 text-gold' : 'text-muted hover:text-parch'}`}>{m === 'normal' ? 'Normal' : m === 'advantage' ? 'Adv' : 'Dis'}</button>
      ))}
    </div>
  );
}

function Portrait({ url, onChange, disabled }: { url: string | null; onChange: (u: string | null) => void; disabled: boolean }) {
  const [busy, setBusy] = useState(false);
  const showToast = useStore(s => s.showToast);
  return (
    <label className={`relative h-28 w-28 shrink-0 rounded-xl overflow-hidden border border-gold-deep bg-panel-3 grid place-items-center cursor-pointer group ${disabled ? 'pointer-events-none' : ''}`}>
      {url ? <img src={url} alt="Portrait" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" /> : <Upload size={22} className="text-muted" />}
      <input type="file" accept="image/*" className="sr-only" disabled={busy || disabled} onChange={async e => {
        const f = e.target.files?.[0]; if (!f) return;
        setBusy(true);
        try { const { url: u } = await api.upload(f); onChange(u); } catch (err) { showToast((err as Error).message, 'error'); } finally { setBusy(false); }
        e.target.value = '';
      }} />
      <span className="absolute bottom-1 inset-x-1 text-[10px] text-center text-parch bg-black/50 rounded">{busy ? 'Uploading…' : 'Portrait'}</span>
    </label>
  );
}

function SpellPicker({ known, classId, allSpells, onChange }: { known: string[]; classId: string; allSpells: SpellDef[]; onChange: (ids: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [level, setLevel] = useState<number | 'all'>('all');
  const list = useMemo(() => allSpells
    .filter(s => s.classes.includes(classId))
    .filter(s => (level === 'all' ? true : s.level === level))
    .filter(s => s.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)), [allSpells, classId, q, level]);
  if (!open) return <button className="btn btn-sm w-full" onClick={() => setOpen(true)}><Plus size={13} /> Add spells to your list</button>;
  return (
    <div className="panel-2 p-3 space-y-2">
      <div className="flex gap-2">
        <input className="input flex-1" placeholder="Search class spells" value={q} onChange={e => setQ(e.target.value)} aria-label="Search class spells" />
        <select className="input sel w-28" value={level} onChange={e => setLevel(e.target.value === 'all' ? 'all' : Number(e.target.value))} aria-label="Spell level">
          <option value="all">All levels</option>
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(l => <option key={l} value={l}>{l === 0 ? 'Cantrip' : `Level ${l}`}</option>)}
        </select>
        <button className="btn btn-ghost btn-sm" onClick={() => setOpen(false)} aria-label="Close spell picker"><X size={14} /></button>
      </div>
      <ul className="grid sm:grid-cols-2 gap-1 max-h-56 overflow-auto">
        {list.map(s => {
          const on = known.includes(s.id);
          return (
            <li key={s.id}>
              <button aria-pressed={on} onClick={() => onChange(on ? known.filter(x => x !== s.id) : [...known, s.id])}
                className={`w-full text-left text-sm px-2 py-1 rounded-md transition-colors ${on ? 'text-gold bg-[#211c14]' : 'text-parch hover:bg-panel-3'}`}>
                {s.name} <span className="text-xs text-muted">{s.level === 0 ? '· cantrip' : `· L${s.level}`}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SpellRow({ spell: s, mod, dc, slotsLeft, onCast, onRoll, onRemove, prepared, onPrepare }: {
  spell: SpellDef; mod: number; dc: number; slotsLeft: number[]; onCast: (lvl: number) => void;
  onRoll: (expr: string, label: string) => void; onRemove: () => void; prepared: boolean; onPrepare: () => void;
}) {
  const [open, setOpen] = useState(false);
  const castLevels = [s.level, ...Array.from({ length: 9 - s.level }, (_, i) => s.level + 1 + i)].filter(l => l >= 1 && (slotsLeft[l - 1] ?? 0) > 0);
  const [lvl, setLvl] = useState(castLevels[0] ?? s.level);
  return (
    <li className="panel-2 p-3">
      <div className="flex items-center gap-2">
        {s.level > 0 && <button className={`chip ${prepared ? 'text-gold border-gold-deep' : ''}`} aria-pressed={prepared} onClick={onPrepare}>{prepared ? 'prepared' : 'not prepared'}</button>}
        <button className="flex-1 text-left min-w-0" onClick={() => setOpen(o => !o)} aria-expanded={open}>
          <span className="text-parch">{s.name}</span>
          <span className="text-xs text-muted"> · {s.level === 0 ? 'cantrip' : `L${s.level}`} {s.school}{s.concentration ? ' · conc.' : ''}</span>
        </button>
        {s.damage && <button className="btn btn-sm" onClick={() => onRoll(s.damage!, `${s.name} (${s.damageType})`)} aria-label={`Roll ${s.name} damage`}>{s.damage}</button>}
        {s.healing && <button className="btn btn-sm" onClick={() => onRoll(`${s.healing}${fmtSigned(mod)}`, `${s.name} healing`)} aria-label={`Roll ${s.name} healing`}>{s.healing}{fmtSigned(mod)}</button>}
        {s.attack && <button className="btn btn-sm" onClick={() => onRoll(`1d20${fmtSigned(mod)}`, `${s.name} spell attack`)} aria-label={`${s.name} spell attack`}>hit {fmtSigned(mod)}</button>}
        {s.save && <span className="chip text-muted">DC {dc}</span>}
        <button className="btn btn-ghost btn-sm" aria-label={`Forget ${s.name}`} onClick={onRemove}><X size={13} /></button>
      </div>
      {open && (
        <div className="mt-3 text-sm text-parch/85 space-y-2 enter">
          <p className="text-xs text-muted">{s.castingTime} · {s.range} · {s.components} · {s.duration}</p>
          <p className="leading-relaxed">{s.description}</p>
          {s.level > 0 && (
            <div className="flex items-center gap-2 pt-1">
              <select className="input sel w-36" value={lvl} onChange={e => setLvl(Number(e.target.value))} aria-label="Slot level to use">
                {castLevels.map(l => <option key={l} value={l}>Level {l} slot</option>)}
              </select>
              <button className="btn btn-sm btn-gold" disabled={!castLevels.length} onClick={() => onCast(lvl)}><Zap size={13} /> Cast</button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function AddItem({ onAdd, onCustom, refs }: { onAdd: (k: 'weapon' | 'armor' | 'gear', id: string) => void; onCustom: (n: string) => void; refs: import('../../../shared/types').RefData }) {
  const [pick, setPick] = useState('');
  const [custom, setCustom] = useState('');
  return (
    <div className="grid sm:grid-cols-[1fr_auto] gap-2">
      <select className="input sel" value={pick} onChange={e => { setPick(e.target.value); if (e.target.value) { const [k, id] = e.target.value.split(':') as ['weapon' | 'armor' | 'gear', string]; onAdd(k, id); setPick(''); } }} aria-label="Add equipment">
        <option value="">Add equipment…</option>
        {refs.equipment.weapons.map(w => <option key={w.id} value={`weapon:${w.id}`}>{w.name} (weapon)</option>)}
        {refs.equipment.armor.map(a => <option key={a.id} value={`armor:${a.id}`}>{a.name} (armor)</option>)}
        {refs.equipment.gear.map(g => <option key={g.id} value={`gear:${g.id}`}>{g.name}</option>)}
      </select>
      <form className="flex gap-1" onSubmit={e => { e.preventDefault(); if (custom.trim()) { onCustom(custom.trim()); setCustom(''); } }}>
        <input className="input w-36" placeholder="Custom item" value={custom} onChange={e => setCustom(e.target.value)} aria-label="Custom item name" maxLength={60} />
        <button className="btn btn-sm" type="submit" aria-label="Add custom item"><Plus size={14} /></button>
      </form>
    </div>
  );
}

