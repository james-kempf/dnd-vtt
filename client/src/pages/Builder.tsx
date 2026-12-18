// Step-by-step character creator: concept, abilities, proficiencies, class features, equipment, spells, review.
// Characters are created at level 1; higher levels are taken one at a time with Level Up on the sheet, so every
// level's choices go through the same flow (shared/levelup.ts).
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Plus, Minus, X } from '../ui/icons';
import { useStore } from '../lib/store';
import { api } from '../lib/api';
import { bookAbbr } from '../../../shared/sources';
import { backgroundIncrease, defaultBackgroundIncrease, emptyCharacter, deriveCharacter, findSubclass, classSpells, flexibleIncrease, type BackgroundIncrease, type FlexibleIncrease } from '../../../shared/character';
import { backgroundAsiOffered, flexibleRaceAsi, levelUpRefs, raceAsiIgnored } from '../../../shared/ruleset';
import { TWIN_SUFFIX } from '../../../shared/sources';
import { useDeriveRefs, useRuleset, useRulesetRefs } from '../lib/ruleset';
import { commitFirstLevel, emptyDraft, missingChoices, planLevel, type LevelDraft } from '../../../shared/levelup';
import { FirstLevelChoices } from '../components/LevelUp';
import { ABILITIES, ABILITY_NAMES, POINT_BUY_BUDGET, POINT_BUY_COST, SKILLS, STANDARD_ARRAY, type Ability, fmtMod, abilityMod } from '../../../shared/rules';
import type { CharacterData, ClassDef, RefData, Ruleset } from '../../../shared/types';
import { Box, Button, Card, Checkbox, Chip, Column, Field, Grid, Input, Label, List, ListItem, NumberStepper, Page, PageHeader, PageBody, Row, Segmented, Dropdown, Text } from '../ui';
import { classStartingItems, matchEquipment } from '../lib/rules-ui';

/** Picker options by name with the sourcebook after non-SRD entries, so an SRD entry and its 2024 twin
 *  ("Dwarf", "Dwarf (2024) · PHB '24") sit together and read apart. */
const sourced = (xs: readonly { id: string; name: string; book?: string; source?: string }[]) => [...xs]
  .sort((a, b) => a.name.localeCompare(b.name))
  .map(x => ({ value: x.id, label: x.source === 'homebrew' ? `${x.name} · Homebrew` : x.book ? `${x.name} · ${bookAbbr(x.book)}` : x.name }));

/** `id` when the view offers it, else its `-2024` twin, else the view's first entry: the default picks (human,
 *  fighter, soldier) follow the campaign ruleset. */
const offered = (xs: readonly { id: string }[], id: string) =>
  xs.some(x => x.id === id) ? id : xs.some(x => x.id === id + TWIN_SUFFIX) ? id + TWIN_SUFFIX : xs[0]?.id ?? id;

const STEPS = ['Concept', 'Abilities', 'Proficiencies', 'Features', 'Equipment', 'Spells', 'Review'];

export default function Builder() {
  const { campaignId } = useParams();
  const cid = Number(campaignId);
  const identity = useStore(s => s.identity)!;
  // Full refs (stamped with the ruleset) for every derived value; `offers` for every list the player picks from (R2).
  // No keep set: a new character has no earlier picks to preserve.
  const refs = useDeriveRefs();
  const offers = useRulesetRefs();
  const ruleset = useRuleset();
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
  // 2024 backgrounds: +2/+1 or +1/+1/+1 among the background's three abilities (reset when the background changes).
  const [bgPick, setBgPick] = useState<BackgroundIncrease | null>(null);
  // 2014-era races without fixed increases ("customizing your origin"): a free +2/+1 or +1/+1/+1 (flexibleRaceAsi).
  const [flexPick, setFlexPick] = useState<FlexibleIncrease>({ mode: '2-1', plus2: 'str', plus1: 'dex' });
  const [extraLangs, setExtraLangs] = useState('');
  const [levelDraft, setLevelDraft] = useState<LevelDraft>(emptyDraft);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  // Keep the race, class and background within the ruleset's offers (the defaults, and after a GM switch), and seed
  // the class kit once the catalogue is in.
  useEffect(() => {
    if (!offers) return;
    const race = offered(offers.races, draft.race);
    const className = offered(offers.classes, draft.className);
    const background = offered(offers.backgrounds, draft.background);
    const classChanged = className !== draft.className;
    if (!classChanged && race === draft.race && background === draft.background && draft.inventory.length) return;
    const c = offers.classes.find(x => x.id === className);
    if (classChanged) { setClassPicks([]); setLevelDraft(emptyDraft()); }
    if (background !== draft.background) setBgPick(defaultBackgroundIncrease(offers.backgrounds.find(b => b.id === background)));
    setDraft(d => ({
      ...d, race, className, background,
      ...(c && (classChanged || !d.inventory.length) ? { inventory: classStartingItems(c, offers.equipment), slotsUsed: Array(9).fill(0) } : {}),
    }));
  }, [offers]); // eslint-disable-line react-hooks/exhaustive-deps

  const cls = refs?.classes.find(c => c.id === draft.className) ?? offers?.classes[0];
  const race = refs?.races.find(r => r.id === draft.race);
  const bg = refs?.backgrounds.find(b => b.id === draft.background);
  const isHalfElf = draft.race === 'half-elf';
  // R4: under 2024 rules a background with ability options replaces the race's fixed increases (the half-elf's free
  // +1/+1 included); the background increase is offered only where the ruleset grants it.
  const raceIgnored = raceAsiIgnored(bg, ruleset);
  const halfElfAsi = isHalfElf && !raceIgnored;
  const bgOffered = backgroundAsiOffered(bg, ruleset);
  const flexOffered = flexibleRaceAsi(race, bg, ruleset);
  const flexBonus = useMemo(() => (flexOffered ? flexibleIncrease(flexPick) : {}), [flexOffered, flexPick]);
  const bgChoice = useMemo(() => bgPick ?? defaultBackgroundIncrease(bg), [bgPick, bg]);
  const bgBonus = useMemo(() => (bgOffered ? backgroundIncrease(bg, bgChoice) : {}), [bgOffered, bg, bgChoice]);

  const update = (patch: Partial<CharacterData>) => setDraft(d => ({ ...d, ...patch }));

  // Final proficiency set is rebuilt from the picks every time, so stepping back is safe.
  const finalDraft = useMemo<CharacterData>(() => {
    const skills = new Set<string>([...(bg?.skills ?? []), ...classPicks, ...racePicks]);
    const langs = new Set<string>(['Common', ...(race?.languages ?? []).filter(l => !/one extra/i.test(l))]);
    extraLangs.split(',').map(s => s.trim()).filter(Boolean).forEach(l => langs.add(l));
    const racialChoices: Partial<Record<Ability, number>> = halfElfAsi
      ? (racePair[0] === racePair[1] ? { [racePair[0]]: 2 } : { [racePair[0]]: 1, [racePair[1]]: 1 })
      : {};
    // The flexible racial increase and the background increase are stored with the free racial choices
    // (racialChoices), added to any there.
    for (const [a, n] of [...Object.entries(flexBonus), ...Object.entries(bgBonus)] as [Ability, number][]) racialChoices[a] = (racialChoices[a] ?? 0) + n;
    return {
      ...draft,
      skillProfs: [...skills],
      languages: [...langs],
      toolProfs: bg?.tools ?? [],
      racialChoices,
      scoreMethod: method,
      hpCurrent: 0,
    };
  }, [draft, bg, race, classPicks, racePicks, extraLangs, racePair, method, halfElfAsi, flexBonus, bgBonus]);

  // Level-1 choices are offered as Level Up offers them (levelUpRefs, stamped with the campaign ruleset).
  const levelOffers = useMemo(() => (refs ? levelUpRefs(refs, ruleset, finalDraft, finalDraft.className) : null), [refs, ruleset, finalDraft]);

  // The level-1 choices (Draconic Resilience, Defense, ...) change HP and AC; until they are complete the
  // Review falls back to the character without them.
  const reviewed = useMemo<CharacterData>(() => {
    if (!levelOffers) return finalDraft;
    try { return commitFirstLevel(finalDraft, levelOffers, levelDraft); } catch { return finalDraft; }
  }, [finalDraft, levelOffers, levelDraft]);
  const derived = useMemo(() => (refs ? deriveCharacter({ ...reviewed, hpCurrent: 1 }, refs) : null), [reviewed, refs]);

  if (!refs || !offers || !levelOffers || !derived || !cls) return <Box pad="8"><Text tone="muted">Loading rules…</Text></Box>;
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
    if (step === 1) return (method !== 'pointbuy' || pointsSpent <= POINT_BUY_BUDGET) && (!flexOffered || Object.keys(flexBonus).length > 0);
    if (step === 2) return classPicks.length === cls.skillChoices && (!isHalfElf || racePicks.length === 2);
    if (step === 3) return missingChoices(finalDraft, levelOffers, planLevel(finalDraft, levelOffers, 1, levelDraft), levelDraft, { needHp: false }).length === 0;
    return true;
  })();

  const create = async () => {
    setBusy(true); setErr('');
    try {
      const data: CharacterData = commitFirstLevel({ ...finalDraft, hpCurrent: maxHp }, levelOffers, levelDraft);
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
    setDraft(d => ({ ...d, className: c.id, slotsUsed: Array(9).fill(0), inventory: classStartingItems(c, offers.equipment) }));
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
              <Dropdown value={draft.race} onChange={race => update({ race })} options={sourced(offers.races)} />
            </Field>
            <Field label="Class" hint={`d${cls.hitDie} hit die · saves: ${cls.saves.map(s => s.toUpperCase()).join(', ')}`}>
              <Dropdown value={draft.className} onChange={id => pickClass(offers.classes.find(c => c.id === id)!)} options={sourced(offers.classes)} />
            </Field>
            <Field label="Background" hint={bg?.feature}>
              <Dropdown value={draft.background} onChange={background => { update({ background }); setBgPick(defaultBackgroundIncrease(offers.backgrounds.find(b => b.id === background))); }} options={sourced(offers.backgrounds)} />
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
                const racial = (raceIgnored ? 0 : race?.asi[a] ?? 0) + (halfElfAsi ? (racePair[0] === a ? 1 : 0) + (racePair[1] === a ? 1 : 0) : 0) + (flexBonus[a] ?? 0);
                const fromBg = bgBonus[a] ?? 0;
                const final = Math.min(20, base + racial + fromBg);
                return (
                  <Card key={a} tone="inset" pad="3">
                    <Row gap="md" align="center">
                      <Column grow gap="none">
                        <Text size="sm" tone="parch">{ABILITY_NAMES[a]} <Text as="span" size="xs" tone="muted" uppercase>{a}</Text></Text>
                        <Text size="xs" tone="muted" numeric>{racial || fromBg ? [`base ${base}`, racial ? `${racial} racial` : '', fromBg ? `${fromBg} background` : ''].filter(Boolean).join(' + ') : ''}</Text>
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
            {raceIgnored && race && Object.values(race.asi).some(Boolean) && (
              <Text size="xs" tone="muted">Under 2024 rules your background's increases replace the {race.name}'s fixed increases.</Text>
            )}
            {flexOffered && <FlexibleRacePicker race={race!.name} pick={flexPick} onChange={setFlexPick} />}
            {bgOffered && bgChoice && (
              <Card tone="inset" pad="4" column gap="2">
                <Label as="p">{bg!.name}: increase {bg!.abilityOptions!.map(a => ABILITY_NAMES[a]).join(', ')}</Label>
                <Box measure="lg">
                  <Segmented size="sm" label="Background increase" value={bgChoice.mode}
                    onChange={mode => setBgPick(mode === '1-1-1' ? { mode } : defaultBackgroundIncrease(bg))} options={[
                      { value: '2-1', label: '+2 and +1' },
                      { value: '1-1-1', label: '+1 to all three' },
                    ]} />
                </Box>
                {bgChoice.mode === '2-1' && (
                  <Row gap="md" align="stretch">
                    {(['plus2', 'plus1'] as const).map(k => (
                      <Dropdown key={k} value={bgChoice[k]} aria-label={k === 'plus2' ? 'Background +2' : 'Background +1'}
                        onChange={(v: Ability) => {
                          const other = k === 'plus2' ? bgChoice.plus1 : bgChoice.plus2;
                          // Picking the other slot's ability swaps the two, so the pick stays valid.
                          const swapped = v === other ? (k === 'plus2' ? bgChoice.plus2 : bgChoice.plus1) : other;
                          setBgPick(k === 'plus2' ? { mode: '2-1', plus2: v, plus1: swapped } : { mode: '2-1', plus2: swapped, plus1: v });
                        }}
                        options={bg!.abilityOptions!.map(a => ({ value: a, label: `${k === 'plus2' ? '+2' : '+1'} ${ABILITY_NAMES[a]}` }))} />
                    ))}
                  </Row>
                )}
              </Card>
            )}
            {halfElfAsi && (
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
            <FirstLevelChoices character={finalDraft} refs={levelOffers} draft={levelDraft} onChange={setLevelDraft} />
          </Box>
        )}

        {step === 4 && (
          <EquipmentStep draft={draft} update={update} refs={offers} cls={cls} />
        )}

        {step === 5 && (
          <SpellStep draft={draft} update={update} refs={offers} cls={cls} ruleset={ruleset} />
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

function SpellStep({ draft, update, refs, cls, ruleset }: { draft: CharacterData; update: (p: Partial<CharacterData>) => void; refs: RefData; cls: ClassDef; ruleset?: Ruleset }) {
  const [q, setQ] = useState('');
  if (cls.caster === 'none') {
    return <Text size="sm" tone="muted">The {cls.name.toLowerCase()} does not cast spells at level one. Nothing to choose here.</Text>;
  }
  const list = classSpells(refs.spells, cls, undefined, ruleset)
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

/** The free racial increase of a 2014-era race without fixed increases: +2 and +1 to two different abilities, or +1
 *  to three. Picking the other slot's ability swaps the two, so a 2/1 pick stays valid. */
function FlexibleRacePicker({ race, pick, onChange }: { race: string; pick: FlexibleIncrease; onChange: (p: FlexibleIncrease) => void }) {
  const three = pick.mode === '1-1-1' ? pick.abilities : [];
  return (
    <Card tone="inset" pad="4" column gap="2">
      <Label as="p">{race}: increase one ability by 2 and another by 1, or three abilities by 1</Label>
      <Box measure="lg">
        <Segmented size="sm" label="Racial increase" value={pick.mode}
          onChange={mode => onChange(mode === '1-1-1' ? { mode, abilities: ['str', 'dex', 'con'] } : { mode, plus2: 'str', plus1: 'dex' })} options={[
            { value: '2-1', label: '+2 and +1' },
            { value: '1-1-1', label: '+1 to three' },
          ]} />
      </Box>
      {pick.mode === '2-1' ? (
        <Row gap="md" align="stretch">
          {(['plus2', 'plus1'] as const).map(k => (
            <Dropdown key={k} value={pick[k]} aria-label={k === 'plus2' ? 'Racial +2' : 'Racial +1'}
              onChange={(v: Ability) => {
                const other = k === 'plus2' ? pick.plus1 : pick.plus2;
                const swapped = v === other ? pick[k] : other;
                onChange(k === 'plus2' ? { mode: '2-1', plus2: v, plus1: swapped } : { mode: '2-1', plus2: swapped, plus1: v });
              }}
              options={ABILITIES.map(a => ({ value: a, label: `${k === 'plus2' ? '+2' : '+1'} ${ABILITY_NAMES[a]}` }))} />
          ))}
        </Row>
      ) : (
        <Column gap="xs">
          <Row wrap gap="1.5" role="group" aria-label="Abilities to increase by 1">
            {ABILITIES.map(a => {
              const on = three.includes(a);
              return (
                <Chip key={a} as="button" type="button" size="sm" tone={on ? 'selected' : 'plain'} interactive={!on} aria-pressed={on}
                  disabled={!on && three.length >= 3}
                  onClick={() => onChange({ mode: '1-1-1', abilities: on ? three.filter(x => x !== a) : [...three, a] })}>
                  +1 {ABILITY_NAMES[a]}
                </Chip>
              );
            })}
          </Row>
          <Text size="xs" tone={three.length === 3 ? 'muted' : 'gold'} numeric>{three.length} / 3 chosen</Text>
        </Column>
      )}
    </Card>
  );
}
