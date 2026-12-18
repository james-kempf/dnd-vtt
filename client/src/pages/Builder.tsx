// Step-by-step character creator: concept, abilities, proficiencies, class features, equipment, spells, review.
// Characters are created at level 1; higher levels are taken one at a time with Level Up on the sheet, so every
// level's choices go through the same flow (shared/levelup.ts).
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Plus, Minus, X } from '../ui/icons';
import { useStore } from '../lib/store';
import { api } from '../lib/api';
import { emptyCharacter, deriveCharacter, findSubclass } from '../../../shared/character';
import { commitFirstLevel, emptyDraft, missingChoices, planLevel, type LevelDraft } from '../../../shared/levelup';
import { FirstLevelChoices } from '../components/LevelUp';
import { ABILITIES, ABILITY_NAMES, POINT_BUY_BUDGET, POINT_BUY_COST, SKILLS, STANDARD_ARRAY, type Ability, fmtMod, abilityMod } from '../../../shared/rules';
import type { CharacterData, ClassDef, RefData } from '../../../shared/types';
import { Box, Button, Card, Checkbox, Chip, Column, Field, Grid, Input, Label, List, ListItem, NumberStepper, Page, PageHeader, PageBody, Row, Segmented, Dropdown, Text } from '../ui';
import { classStartingItems, matchEquipment } from '../lib/rules-ui';

const STEPS = ['Concept', 'Abilities', 'Proficiencies', 'Features', 'Equipment', 'Spells', 'Review'];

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
  const [levelDraft, setLevelDraft] = useState<LevelDraft>(emptyDraft);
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

  // The level-1 choices (Draconic Resilience, Defense, ...) change HP and AC; until they are complete the
  // Review falls back to the character without them.
  const reviewed = useMemo<CharacterData>(() => {
    if (!refs) return finalDraft;
    try { return commitFirstLevel(finalDraft, refs, levelDraft); } catch { return finalDraft; }
  }, [finalDraft, refs, levelDraft]);
  const derived = useMemo(() => (refs ? deriveCharacter({ ...reviewed, hpCurrent: 1 }, refs) : null), [reviewed, refs]);

  if (!refs || !derived || !cls) return <Box pad="8"><Text tone="muted">Loading rules…</Text></Box>;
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
    if (step === 3) return missingChoices(finalDraft, refs, planLevel(finalDraft, refs, 1, levelDraft), levelDraft, { needHp: false }).length === 0;
    return true;
  })();

  const create = async () => {
    setBusy(true); setErr('');
    try {
      const data: CharacterData = commitFirstLevel({ ...finalDraft, hpCurrent: maxHp }, refs, levelDraft);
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
    setLevelDraft(emptyDraft());
    setDraft(d => ({ ...d, className: c.id, slotsUsed: Array(9).fill(0), inventory: classStartingItems(c, refs.equipment) }));
  };

  return (
    <Page>
      <PageHeader title={draft.name || 'New character'} actions={
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)}><X size={14} /> Cancel</Button>
      } />

      <PageBody>
      <Box mb="6">
        <Row as="ol" wrap gap="sm" align="stretch" aria-label="Steps">
          {STEPS.map((s, i) => (
            <ListItem key={s}>
              <Chip as="button" size="lg" tone={i === step ? 'selected' : i < step ? 'plain' : 'muted'} onClick={() => i <= step && setStep(i)} aria-current={i === step ? 'step' : undefined}>
                <Text as="span" numeric>{i + 1}</Text> {s}
              </Chip>
            </ListItem>
          ))}
        </Row>
      </Box>

      <Card as="section" pad="page" enter>
        {step === 0 && (
          <Grid columns={{ xs: 1, md: 2 }} gap="lg">
            <Field label="Character name">
              <Input scale="base" value={draft.name} onChange={e => update({ name: e.target.value })} maxLength={60} placeholder="Name your hero" aria-label="Character name" />
            </Field>
            <Field label="Race" hint={race?.traits.join(' · ')}>
              <Dropdown value={draft.race} onChange={race => update({ race })} options={refs.races.map(r => ({ value: r.id, label: r.name }))} />
            </Field>
            <Field label="Class" hint={`d${cls.hitDie} hit die · saves: ${cls.saves.map(s => s.toUpperCase()).join(', ')}`}>
              <Dropdown value={draft.className} onChange={id => pickClass(refs.classes.find(c => c.id === id)!)} options={refs.classes.map(c => ({ value: c.id, label: c.name }))} />
            </Field>
            <Field label="Background" hint={bg?.feature}>
              <Dropdown value={draft.background} onChange={background => update({ background })} options={refs.backgrounds.map(b => ({ value: b.id, label: b.name }))} />
            </Field>
            <Field label="Alignment">
              <Input value={draft.alignment} onChange={e => update({ alignment: e.target.value })} placeholder="e.g. Chaotic good" maxLength={40} />
            </Field>
          </Grid>
        )}

        {step === 1 && (
          <Box column gap="5">
            <Box measure="lg">
              <Segmented size="lg" label="Score method" value={method} onChange={setMethodAndScores} options={[
                { value: 'standard', label: 'Standard array' },
                { value: 'pointbuy', label: 'Point buy' },
                { value: 'manual', label: 'Manual' },
              ]} />
            </Box>
            {method === 'pointbuy' && (
              <Text size="sm" numeric tone={pointsSpent > POINT_BUY_BUDGET ? 'enemy' : 'muted'}>Points spent {pointsSpent} / {POINT_BUY_BUDGET}</Text>
            )}
            {method === 'standard' && !standardValid && (
              <Text size="sm" tone="gold">Assign each of 15, 14, 13, 12, 10, 8 once.</Text>
            )}
            <Grid columns={{ xs: 1, sm: 2 }} gap="md">
              {ABILITIES.map(a => {
                const base = draft.baseScores[a];
                const racial = (race?.asi[a] ?? 0) + (draft.race === 'half-elf' ? (racePair[0] === a ? 1 : 0) + (racePair[1] === a ? 1 : 0) : 0);
                const final = Math.min(20, base + racial);
                return (
                  <Card key={a} tone="inset" pad="3">
                    <Row gap="md" align="center">
                      <Column grow gap="none">
                        <Text size="sm" tone="parch">{ABILITY_NAMES[a]} <Text as="span" size="xs" tone="muted" uppercase>{a}</Text></Text>
                        <Text size="xs" tone="muted" numeric>{racial ? `base ${base} + ${racial} racial` : ''}</Text>
                      </Column>
                      {method === 'standard' && (
                        <Dropdown width="20" value={base} aria-label={`${ABILITY_NAMES[a]} base score`} onChange={v => update({ baseScores: { ...draft.baseScores, [a]: v } })}
                          options={STANDARD_ARRAY.map(v => ({ value: v, label: String(v) }))} />
                      )}
                      {method === 'pointbuy' && (
                        <NumberStepper label={`${ABILITY_NAMES[a]} base score`} value={base} min={8} max={15} size="sm"
                          onChange={n => update({ baseScores: { ...draft.baseScores, [a]: n } })} />
                      )}
                      {method === 'manual' && (
                        <NumberStepper label={`${ABILITY_NAMES[a]} base score`} value={base} min={3} max={20} size="sm"
                          onChange={n => update({ baseScores: { ...draft.baseScores, [a]: n } })} />
                      )}
                      <Box width="14" textRight>
                        <Text size="xl" font="display" numeric tone="parch" leading="none">{final}</Text>
                        <Text size="xs" tone="gold" numeric>{fmtMod(abilityMod(final))}</Text>
                      </Box>
                    </Row>
                  </Card>
                );
              })}
            </Grid>
            {isHalfElf && (
              <Card tone="inset" pad="4" column gap="2">
                <Label as="p">Half-elf: +1 to two abilities other than Charisma</Label>
                <Row gap="md" align="stretch">
                  {[0, 1].map(i => (
                    <Dropdown key={i} value={racePair[i]} aria-label={`Racial bonus ${i + 1}`}
                      onChange={v => { const p = [...racePair] as [Ability, Ability]; p[i] = v; setRacePair(p); }}
                      options={ABILITIES.filter(a => a !== 'cha').map(a => ({ value: a, label: ABILITY_NAMES[a] }))} />
                  ))}
                </Row>
              </Card>
            )}
          </Box>
        )}

        {step === 2 && (
          <Box column gap="6">
            <Column gap="sm">
              <Label as="p">Class skills · choose {cls.skillChoices}</Label>
              <Row wrap gap="1.5">
                {SKILLS.filter(s => cls.skills.includes(s.id)).map(s => {
                  const on = classPicks.includes(s.id);
                  const locked = !on && classPicks.length >= cls.skillChoices;
                  return (
                    <Chip key={s.id} as="button" size="sm" tone={on ? 'selected' : 'plain'} interactive={!on} aria-pressed={on} disabled={locked} onClick={() => setClassPicks(p => on ? p.filter(x => x !== s.id) : [...p, s.id])}>{s.name}</Chip>
                  );
                })}
              </Row>
              <Text size="xs" tone="muted" numeric>{classPicks.length} / {cls.skillChoices} chosen</Text>
            </Column>
            {bg && (
              <Column gap="sm">
                <Label as="p">From background · {bg.name}</Label>
                <Row wrap gap="1.5">{bg.skills.map(s => <Chip key={s} tone="gold">{SKILLS.find(x => x.id === s)?.name ?? s}</Chip>)}</Row>
              </Column>
            )}
            {isHalfElf && (
              <Column gap="sm">
                <Label as="p">Half-elf · choose two more skills · {racePicks.length}/2</Label>
                <Row wrap gap="1.5">
                  {SKILLS.filter(s => !bg?.skills.includes(s.id) && !classPicks.includes(s.id)).map(s => {
                    const on = racePicks.includes(s.id);
                    const locked = !on && racePicks.length >= 2;
                    return (
                      <Chip key={s.id} as="button" size="sm" tone={on ? 'selected' : 'plain'} interactive={!on} aria-pressed={on} disabled={locked} onClick={() => setRacePicks(p => on ? p.filter(x => x !== s.id) : [...p, s.id])}>{s.name}</Chip>
                    );
                  })}
                </Row>
              </Column>
            )}
            <Field label="Extra languages" hint="Comma-separated, e.g. Elvish, Dwarvish. Your background and race grant the rest.">
              <Input value={extraLangs} onChange={e => setExtraLangs(e.target.value)} placeholder="Elvish, Thieves' Cant" maxLength={120} />
            </Field>
            <Text size="xs" tone="muted">Tools from background: {bg?.tools.join(', ') || 'none'}. Languages: {finalDraft.languages.join(', ')}.</Text>
          </Box>
        )}

        {step === 3 && (
          <Box column gap="4">
            <Text size="sm" tone="muted">What a level-1 {cls.name.toLowerCase()} gains. Later levels are added with Level up on the sheet.</Text>
            <FirstLevelChoices character={finalDraft} refs={refs} draft={levelDraft} onChange={setLevelDraft} />
          </Box>
        )}

        {step === 4 && (
          <EquipmentStep draft={draft} update={update} refs={refs} cls={cls} />
        )}

        {step === 5 && (
          <SpellStep draft={draft} update={update} refs={refs} cls={cls} />
        )}

        {step === 6 && (
          <Box column gap="5">
            <Grid columns={{ xs: 1, sm: 4 }} gap="md">
              <Mini label="HP" value={String(maxHp)} />
              <Mini label="AC" value={String(derived.ac)} hint={derived.acSource} />
              <Mini label="Initiative" value={fmtMod(derived.initiative)} />
              <Mini label="Speed" value={`${derived.speed} ft`} />
            </Grid>
            <Grid columns={{ xs: 1, sm: 2 }} gap="lg">
              <Card tone="inset" pad="4" column gap="2">
                <Label as="p">Abilities</Label>
                <Box textCenter>
                  <Grid columns={3} gap="sm">
                    {ABILITIES.map(a => (
                      <Column key={a} gap="none">
                        <Text size="tiny" tone="muted" uppercase>{a}</Text>
                        <Text size="lg" font="display" numeric leading="tight">{derived.scores[a]}</Text>
                        <Text size="xs" tone="gold" numeric>{fmtMod(derived.mods[a])}</Text>
                      </Column>
                    ))}
                  </Grid>
                </Box>
              </Card>
              <Card tone="inset" pad="4" column gap="1">
                <Text size="sm"><Text as="span" tone="muted">Race</Text> {race?.name} · <Text as="span" tone="muted">Class</Text> {cls.name} {draft.level}{findSubclass(cls, levelDraft.subclass) ? ` (${findSubclass(cls, levelDraft.subclass)!.name})` : ''} · <Text as="span" tone="muted">Background</Text> {bg?.name}</Text>
                <Text size="sm"><Text as="span" tone="muted">Saves</Text> {cls.saves.map(s => s.toUpperCase()).join(', ')}</Text>
                <Text size="sm"><Text as="span" tone="muted">Skills</Text> {finalDraft.skillProfs.map(s => SKILLS.find(x => x.id === s)?.name ?? s).join(', ')}</Text>
                <Text size="sm"><Text as="span" tone="muted">Passive Perception</Text> {derived.passivePerception}</Text>
                <Text size="sm"><Text as="span" tone="muted">Carrying</Text> {derived.weight} lb of {derived.carryCapacity} lb</Text>
              </Card>
            </Grid>
            {err && <Text size="sm" tone="enemy" role="alert">{err}</Text>}
            <Text size="xs" tone="muted">Your character starts at level 1. Use Level up on the sheet to advance; each level asks for hit points and that level's choices.</Text>
          </Box>
        )}
      </Card>

      <Box mt="5">
        <Row justify="space-between" gap="md">
          <Button onClick={() => setStep(s => Math.max(0, s - 1))} disabled={step === 0}><ArrowLeft size={15} /> Back</Button>
          {step < STEPS.length - 1 ? (
            <Button variant="gold" onClick={() => setStep(s => s + 1)} disabled={!canNext}>Next <ArrowRight size={15} /></Button>
          ) : (
            <Button variant="gold" onClick={create} disabled={busy || !draft.name.trim()}><Check size={15} /> {busy ? 'Creating…' : 'Create character'}</Button>
          )}
        </Row>
      </Box>
      </PageBody>
    </Page>
  );
}

function Mini({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card tone="inset" pad="3" textCenter>
      <Label as="p">{label}</Label>
      <Text size="2xl" font="display" numeric tone="parch">{value}</Text>
      {hint && <Text size="tiny" tone="muted" truncate>{hint}</Text>}
    </Card>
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
    <Box column gap="5">
      <Text size="sm" tone="muted">Starting kit for a {cls.name.toLowerCase()}. Toggle what you wear and wield; add anything else from the catalogue.</Text>
      <List gap="2">
        {inv.map((it, i) => (
          <Card as="li" key={it.uid} tone="inset" pad="3">
            <Row gap="md" align="center">
              <Checkbox checked={it.equipped} disabled={it.kind !== 'weapon' && it.kind !== 'armor'} onChange={e => setInv(inv.map((x, j) => j === i ? { ...x, equipped: e.target.checked } : x))} aria-label={`Equip ${it.name}`} />
              <Column grow>
                <Text as="span" size="sm" tone="parch">{it.name} <Text as="span" size="xs" tone="muted">· {it.kind}</Text></Text>
              </Column>
              <NumberStepper label={`Quantity of ${it.name}`} value={it.qty} min={1} max={99} size="sm" onChange={n => setInv(inv.map((x, j) => j === i ? { ...x, qty: n } : x))} />
              <Button variant="ghost" size="sm" aria-label={`Remove ${it.name}`} onClick={() => setInv(inv.filter((_, j) => j !== i))}><Minus size={14} /></Button>
            </Row>
          </Card>
        ))}
      </List>
      <Row gap="sm" align="stretch">
        <Dropdown width="fill" value={pick} onChange={setPick} aria-label="Add from catalogue" placeholder="Add from the catalogue…"
          options={catalogue.map(c => ({ value: c.id, label: c.name }))} />
        <Button onClick={add} disabled={!pick}><Plus size={14} /> Add</Button>
      </Row>
    </Box>
  );
}

function SpellStep({ draft, update, refs, cls }: { draft: CharacterData; update: (p: Partial<CharacterData>) => void; refs: RefData; cls: ClassDef }) {
  const [q, setQ] = useState('');
  if (cls.caster === 'none') {
    return <Text size="sm" tone="muted">The {cls.name.toLowerCase()} does not cast spells at level one. Nothing to choose here.</Text>;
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
    <Box column gap="4">
      <Text size="sm" tone="muted">Pick the spells {cls.name.toLowerCase()}s start with. Your sheet lets you change them later. {known.size} chosen.</Text>
      <Input placeholder="Filter spells…" value={q} onChange={e => setQ(e.target.value)} aria-label="Filter spells" />
      <Box scroll="both" maxHeight="list" padRight="1">
        <Grid as="ul" columns={{ xs: 1, sm: 2 }} gap="sm">
          {list.map(s => (
            <ListItem key={s.id}>
              <Card as="button" type="button" tone={known.has(s.id) ? 'choiceOn' : 'choice'} pad="3" block textLeft aria-pressed={known.has(s.id)} onClick={() => toggle(s.id)}>
                <Row as="span" gap="sm" align="center">
                  <Column as="span" grow><Text as="span" size="sm" tone="parch">{s.name}</Text></Column>
                  <Text as="span" size="xs" tone="muted">{s.level === 0 ? 'cantrip' : `level ${s.level}`}</Text>
                </Row>
                <Text as="span" block size="xs" tone="muted" mt="0.5">{s.school} · {s.castingTime}</Text>
              </Card>
            </ListItem>
          ))}
        </Grid>
      </Box>
    </Box>
  );
}
