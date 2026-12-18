// Level Up: a guided flow for taking the next class level (hit points, subclass, new features and their
// choices, Ability Score Improvement or feat, spells, then a summary). The rules live in shared/levelup.ts;
// this file only collects the draft. `FirstLevelChoices` reuses the choice sections for the builder.
import { useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Check, Dices } from '../ui/icons';
import { deriveCharacter, finalScores } from '../../../shared/character';
import { emptyDraft, featAllowed, missingChoices, planLevel, preparedCount, commitLevel, type LevelDraft, type LevelPlan, type SpellPick } from '../../../shared/levelup';
import { ABILITIES, ABILITY_NAMES, SKILLS, fmtMod, ordinal, type Ability } from '../../../shared/rules';
import { roll as rollDice } from '../../../shared/dice';
import { bookAbbr } from '../../../shared/sources';
import { levelUpRefs } from '../../../shared/ruleset';

/** " · PHB '24" after a sourcebook entry's name; nothing for SRD. */
const bookTag = (book?: string) => (book ? ` · ${bookAbbr(book)}` : '');
import type { CharacterData, FeatDef, RefData } from '../../../shared/types';
import { Box, Button, Card, Chip, Column, Dialog, Dropdown, Grid, Input, Label, List, ListItem, NumberStepper, PickerOption, Row, Segmented, Text } from '../ui';

type StepId = 'hp' | 'subclass' | 'features' | 'asi' | 'spells' | 'summary';
const STEP_LABEL: Record<StepId, string> = {
  hp: 'Hit points', subclass: 'Subclass', features: 'Features', asi: 'Ability scores', spells: 'Spells', summary: 'Confirm',
};

const skillName = (id: string) => SKILLS.find(s => s.id === id)?.name ?? id;

/** Which step a missing item (from missingChoices) belongs to. */
function stepOf(item: string, plan: LevelPlan): StepId {
  if (item === 'Hit points') return 'hp';
  if (item === (plan.cls.subclassLabel ?? 'Subclass')) return 'subclass';
  if (item === 'Ability Score Improvement' || item === 'Feat' || item === 'Feat ability') return 'asi';
  if (item === 'Spell swap' || plan.spellPicks.some(p => p.label === item)) return 'spells';
  return 'features';
}

/** `refs`: FULL reference data stamped with the campaign ruleset (useDeriveRefs). The choices are offered from
 *  levelUpRefs (R3: a class outside the campaign ruleset levels with its own edition's content); every derived value
 *  shown here (CON modifier, scores, summary) comes from the full refs, as on the sheet (R2). */
export function LevelUpDialog({ character: c, refs, onConfirm, onClose }: {
  character: CharacterData; refs: RefData; onConfirm: (next: CharacterData) => void; onClose: () => void;
}) {
  const level = c.level + 1;
  const [draft, setDraft] = useState<LevelDraft>(emptyDraft);
  const [hpMode, setHpMode] = useState<'average' | 'roll' | 'manual'>('average');
  const [rolled, setRolled] = useState<number | null>(null);
  const offers = useMemo(() => levelUpRefs(refs, refs.ruleset, c, c.className), [refs, c]);
  const plan = useMemo(() => planLevel(c, offers, level, draft), [c, offers, level, draft]);
  const hp = hpMode === 'average' ? plan.avgHp : hpMode === 'roll' ? rolled ?? undefined : draft.hp;
  const full = { ...draft, hp };
  const missing = missingChoices(c, offers, plan, full);
  const hasSpells = plan.spellPicks.length > 0 || !!plan.swap || plan.slotsAfter.some(n => n > 0);
  const steps: StepId[] = ['hp', ...(plan.needsSubclass ? ['subclass' as const] : []), 'features', ...(plan.asi ? ['asi' as const] : []), ...(hasSpells ? ['spells' as const] : []), 'summary'];
  const [stepId, setStepId] = useState<StepId>('hp');
  const idx = Math.max(0, steps.indexOf(stepId));
  const step = steps[idx];
  const incomplete = new Set(missing.map(m => stepOf(m, plan)));
  // The confirmed result, once every required choice is made (also drives the summary).
  let preview: CharacterData | null = null;
  if (!missing.length) {
    try { preview = commitLevel(c, offers, full); } catch { preview = null; }
  }

  const set = (patch: Partial<LevelDraft>) => setDraft(d => ({ ...d, ...patch }));
  const conMod = deriveCharacter(c, refs).mods.con;

  return (
    <Dialog title={`Level up: ${c.name || 'Adventurer'} to ${plan.cls.name} ${level}`} size="wide" onClose={onClose}>
      <Box column gap="5">
        <Row as="ol" wrap gap="sm" aria-label="Level up steps">
          {steps.map((s, i) => (
            <ListItem key={s}>
              <Chip as="button" type="button" size="lg" tone={s === step ? 'selected' : 'plain'} interactive={s !== step}
                aria-current={s === step ? 'step' : undefined} onClick={() => setStepId(s)}>
                <Text as="span" numeric>{i + 1}</Text> {s === 'subclass' ? plan.cls.subclassLabel ?? STEP_LABEL[s] : STEP_LABEL[s]}
                {s !== 'summary' && incomplete.has(s) && <Text as="span" tone="gold" aria-label="needs a choice"> •</Text>}
              </Chip>
            </ListItem>
          ))}
        </Row>

        {step === 'hp' && (
          <Column gap="md">
            <Text size="sm" tone="muted">Each level adds one hit die (d{plan.hitDie}) plus your CON modifier ({fmtMod(conMod)}) to your hit point maximum.</Text>
            <Box measure="lg">
              <Segmented size="lg" label="Hit point method" value={hpMode} onChange={m => { setHpMode(m); if (m === 'manual' && draft.hp === undefined) set({ hp: plan.avgHp }); }} options={[
                { value: 'average', label: `Take average (${plan.avgHp})` },
                { value: 'roll', label: `Roll d${plan.hitDie}` },
                { value: 'manual', label: 'Enter a roll' },
              ]} />
            </Box>
            {hpMode === 'roll' && (
              <Row gap="md" align="center">
                <Button onClick={() => setRolled(rollDice(`1d${plan.hitDie}`).total)} disabled={rolled !== null}><Dices size={14} /> {rolled === null ? `Roll d${plan.hitDie}` : 'Rolled'}</Button>
                {rolled !== null && <Text size="xl" font="display" numeric tone="parch">{rolled}</Text>}
              </Row>
            )}
            {hpMode === 'manual' && (
              <NumberStepper label={`Hit die result (1 to ${plan.hitDie})`} value={draft.hp ?? plan.avgHp} min={1} max={plan.hitDie} onChange={n => set({ hp: n })} />
            )}
            {hp !== undefined && (
              <Text size="sm" tone="parch" numeric>Hit point maximum +{Math.max(1, hp) + conMod + (plan.subclass?.id === 'draconic' ? 1 : 0)}</Text>
            )}
          </Column>
        )}

        {step === 'subclass' && <SubclassPicker plan={plan} value={draft.subclass} onChange={subclass => set({ subclass, options: {}, spells: {} })} />}

        {step === 'features' && <FeatureChoices character={c} plan={plan} draft={draft} set={set} />}

        {step === 'asi' && <AsiStep character={c} refs={refs} plan={plan} draft={draft} set={set} />}

        {step === 'spells' && <SpellsStep character={c} refs={refs} plan={plan} draft={draft} set={set} />}

        {step === 'summary' && (
          <Column gap="md">
            {missing.length > 0 && (
              <Card tone="inset" pad="3" role="status">
                <Text size="sm" tone="gold">Still to choose: {missing.join(', ')}.</Text>
              </Card>
            )}
            <Summary before={c} after={preview} plan={plan} refs={refs} />
          </Column>
        )}

        <Row justify="space-between" gap="md">
          <Button onClick={() => (idx === 0 ? onClose() : setStepId(steps[idx - 1]))}><ArrowLeft size={15} /> {idx === 0 ? 'Cancel' : 'Back'}</Button>
          {step !== 'summary'
            ? <Button onClick={() => setStepId(steps[idx + 1])}>Next <ArrowRight size={15} /></Button>
            : <Button variant="gold" disabled={!preview} onClick={() => preview && onConfirm(preview)}><Check size={15} /> Confirm level {level}</Button>}
        </Row>
      </Box>
    </Dialog>
  );
}

/** Builder: the level-1 choices of a class (subclass at 1st level, Fighting Style, Expertise, ...). */
export function FirstLevelChoices({ character, refs, draft, onChange }: {
  character: CharacterData; refs: RefData; draft: LevelDraft; onChange: (d: LevelDraft) => void;
}) {
  const plan = planLevel(character, refs, 1, draft);
  const set = (patch: Partial<LevelDraft>) => onChange({ ...draft, ...patch });
  return (
    <Box column gap="6">
      {plan.needsSubclass && <SubclassPicker plan={plan} value={draft.subclass} onChange={subclass => set({ subclass, options: {} })} />}
      <FeatureChoices character={character} plan={plan} draft={draft} set={set} />
    </Box>
  );
}

function SubclassPicker({ plan, value, onChange }: { plan: LevelPlan; value?: string; onChange: (id: string) => void }) {
  return (
    <Column gap="sm">
      <Label as="p">Choose your {plan.cls.subclassLabel ?? 'subclass'}</Label>
      <Grid as="ul" columns={{ xs: 1, sm: 2 }} gap="sm">
        {(plan.cls.subclasses ?? []).map(s => (
          <ListItem key={s.id}>
            {/* Picking the chosen subclass again changes nothing: onChange clears the picks that depend on it. */}
            <Card as="button" type="button" tone={value === s.id ? 'choiceOn' : 'choice'} pad="3" block textLeft aria-pressed={value === s.id} onClick={() => value !== s.id && onChange(s.id)}>
              <Text as="span" block tone="parch">{s.name}{s.book && <Text as="span" size="xs" tone="muted">{bookTag(s.book)}</Text>}</Text>
              <Text as="span" block size="xs" tone="muted" mt="0.5">{s.description}</Text>
              <Text as="span" block size="xs" tone="muted" mt="1">{s.features.map(f => `${ordinal(f.level)}: ${f.name}`).join(' · ')}</Text>
            </Card>
          </ListItem>
        ))}
      </Grid>
      <Text size="xs" tone="muted">The {(plan.cls.subclassLabel ?? 'subclass').toLowerCase()} options follow the campaign ruleset.</Text>
    </Column>
  );
}

/** New features at this level, with the option, skill and expertise picks they ask for. */
function FeatureChoices({ character: c, plan, draft, set }: {
  character: CharacterData; plan: LevelPlan; draft: LevelDraft; set: (p: Partial<LevelDraft>) => void;
}) {
  const toggle = (list: string[], id: string, max: number) => list.includes(id) ? list.filter(x => x !== id) : list.length < max ? [...list, id] : list;
  if (!plan.features.length && !plan.masteryPick) return <Text size="sm" tone="muted">No new features at this level.</Text>;
  return (
    <List gap="4">
      {plan.features.map(({ def: f, source }) => {
        const pick = plan.optionPicks.find(p => p.feature.id === f.id);
        const featPick = plan.featPicks.find(p => p.feature.id === f.id);
        const chosen = draft.options[f.id] ?? [];
        return (
          <ListItem key={f.id}>
            <Card tone="inset" pad="3" column gap="2">
              <Row wrap gap="sm" align="center">
                <Text as="span" tone="parch">{f.name}</Text>
                <Chip tone="muted">{source}</Chip>
              </Row>
              <Text size="sm" tone="parch85" leading="relaxed">{f.description}</Text>
              {f.subclass && plan.subclass && <Text size="sm" tone="gold">{plan.subclass.name}</Text>}
              {f.asi && <Text size="xs" tone="muted">Choose it in the Ability scores step.</Text>}
              {featPick && (
                <Column gap="xs">
                  <Label as="p">Choose a {featPick.category === 'epic-boon' ? 'Epic Boon' : 'Fighting Style'} feat</Label>
                  {!featPick.feats.length && <Text size="xs" tone="muted">No feat of this kind is open to you right now.</Text>}
                  <Grid as="ul" columns={{ xs: 1, sm: 2 }} gap="xs">
                    {featPick.feats.map(x => (
                      <ListItem key={x.id}>
                        <PickerOption on={draft.featPicks?.[f.id] === x.id} onClick={() => set({ featPicks: { ...draft.featPicks, [f.id]: x.id } })}>
                          {x.name}{x.book && <Text as="span" size="xs" tone="muted">{bookTag(x.book)}</Text>}
                          {x.prereqText && <Text as="span" block size="xs" tone="muted">Requires {x.prereqText}</Text>}
                          <Text as="span" block size="xs" tone="muted">{x.description}</Text>
                        </PickerOption>
                      </ListItem>
                    ))}
                  </Grid>
                  {(() => {
                    const picked = featPick.feats.find(x => x.id === draft.featPicks?.[f.id]);
                    return picked && <FeatAbilityPick feat={picked} draft={draft} set={set} />;
                  })()}
                </Column>
              )}
              {pick && (
                <Column gap="xs">
                  <Label as="p">Choose {pick.required} · {chosen.length} / {pick.required}</Label>
                  {pick.required < pick.count && <Text size="xs" tone="muted">Only {pick.available.length} option(s) are open to you right now.</Text>}
                  <Grid as="ul" columns={{ xs: 1, sm: 2 }} gap="xs">
                    {pick.available.map(o => {
                      const on = chosen.includes(o.id);
                      return (
                        <ListItem key={o.id}>
                          <PickerOption on={on} onClick={() => set({ options: { ...draft.options, [f.id]: toggle(chosen, o.id, pick.required) } })}>
                            {o.name}
                            <Text as="span" block size="xs" tone="muted">{o.description}</Text>
                          </PickerOption>
                        </ListItem>
                      );
                    })}
                  </Grid>
                </Column>
              )}
            </Card>
          </ListItem>
        );
      })}
      {plan.masteryPick && (
        <ListItem>
          <MasteryPicks pick={plan.masteryPick} chosen={draft.masteries ?? []} onChange={masteries => set({ masteries })} />
        </ListItem>
      )}
      {plan.skills && (
        <ListItem>
          <SkillChips label={`Skill proficiencies · choose ${plan.skills.required}`} pool={plan.skills.pool} chosen={draft.skills} max={plan.skills.required}
            onChange={skills => set({ skills, expertise: draft.expertise.filter(s => c.skillProfs.includes(s) || skills.includes(s)) })} />
        </ListItem>
      )}
      {plan.expertise && (
        <ListItem>
          <SkillChips label={`Expertise · choose ${plan.expertise.required} of your proficient skills`} pool={plan.expertise.pool} chosen={draft.expertise} max={plan.expertise.required}
            onChange={expertise => set({ expertise })} />
        </ListItem>
      )}
    </List>
  );
}

function MasteryPicks({ pick, chosen, onChange }: { pick: NonNullable<LevelPlan['masteryPick']>; chosen: string[]; onChange: (ids: string[]) => void }) {
  return (
    <Column gap="sm">
      <Label as="p">Weapon Mastery · choose {pick.required} · {chosen.length} / {pick.required}</Label>
      {pick.required < pick.count && <Text size="xs" tone="muted">Only {pick.pool.length} weapon(s) you are proficient with have a mastery you lack.</Text>}
      <Row wrap gap="1.5">
        {pick.pool.map(w => {
          const on = chosen.includes(w.id);
          return (
            <Chip key={w.id} as="button" type="button" size="sm" tone={on ? 'selected' : 'plain'} interactive={!on} aria-pressed={on} disabled={!on && chosen.length >= pick.required}
              onClick={() => onChange(on ? chosen.filter(x => x !== w.id) : [...chosen, w.id])}>
              {w.name} <Text as="span" size="xs" tone="muted">· {w.mastery}</Text>
            </Chip>
          );
        })}
      </Row>
    </Column>
  );
}

function SkillChips({ label, pool, chosen, max, onChange }: { label: string; pool: string[]; chosen: string[]; max: number; onChange: (ids: string[]) => void }) {
  return (
    <Column gap="sm">
      <Label as="p">{label}</Label>
      <Row wrap gap="1.5">
        {pool.map(id => {
          const on = chosen.includes(id);
          return (
            <Chip key={id} as="button" type="button" size="sm" tone={on ? 'selected' : 'plain'} interactive={!on} aria-pressed={on} disabled={!on && chosen.length >= max}
              onClick={() => onChange(on ? chosen.filter(x => x !== id) : [...chosen, id])}>{skillName(id)}</Chip>
          );
        })}
      </Row>
      <Text size="xs" tone="muted" numeric>{chosen.length} / {max} chosen</Text>
    </Column>
  );
}

/** The ability a feat raises, when its increase offers a choice (FeatDef.asi); nothing for fixed or no increase. */
function FeatAbilityPick({ feat, scores, draft, set }: { feat: FeatDef; scores?: Record<Ability, number>; draft: LevelDraft; set: (p: Partial<LevelDraft>) => void }) {
  const asi = feat.asi;
  if (!asi || asi.abilities.length < 2) return null;
  const amount = asi.amount ?? 1, max = asi.max ?? 20;
  return (
    <Column gap="xs">
      <Label as="p">{feat.name}: raise one ability by {amount} (maximum {max})</Label>
      <Grid as="ul" columns={{ xs: 2, sm: 3 }} gap="xs">
        {asi.abilities.map(a => (
          <ListItem key={a}>
            <PickerOption on={draft.featAsi?.[feat.id] === a} onClick={() => set({ featAsi: { ...draft.featAsi, [feat.id]: a } })}>
              {ABILITY_NAMES[a]}
              {scores && <Text as="span" block size="xs" tone="muted" numeric>{scores[a]} → {Math.max(scores[a], Math.min(max, scores[a] + amount))}</Text>}
            </PickerOption>
          </ListItem>
        ))}
      </Grid>
    </Column>
  );
}

/** "Requires Strength 13, level 4, Spellcasting feature", or '' when the feat has no prerequisite. */
function featRequirement(f: FeatDef): string {
  const p = f.prereq;
  const parts = [
    p?.ability && p.min !== undefined ? `${ABILITY_NAMES[p.ability]} ${p.min}` : '',
    p?.level ? `level ${p.level}` : '',
    f.prereqText ?? '',
  ].filter(Boolean);
  return parts.length ? `Requires ${parts.join(', ')}` : '';
}

function AsiStep({ character: c, refs, plan, draft, set }: { character: CharacterData; refs: RefData; plan: LevelPlan; draft: LevelDraft; set: (p: Partial<LevelDraft>) => void }) {
  const scores = finalScores(c, refs);
  const spent = ABILITIES.reduce((n, a) => n + (draft.asi[a] ?? 0), 0);
  return (
    <Column gap="md">
      <Box measure="lg">
        <Segmented size="lg" label="Improvement" value={draft.asiMode} onChange={asiMode => set({ asiMode })} options={[
          { value: 'asi', label: 'Ability Score Improvement' },
          { value: 'feat', label: 'Feat' },
        ]} />
      </Box>
      {draft.asiMode === 'asi' ? (
        <>
          <Text size="sm" tone="muted" numeric>Add +2 to one score or +1 to two scores. A score cannot go above 20. Points left: {Math.max(0, 2 - spent)}.</Text>
          <Grid columns={{ xs: 1, sm: 2 }} gap="sm">
            {ABILITIES.map(a => {
              const add = draft.asi[a] ?? 0;
              const max = Math.min(2, 20 - scores[a], add + 2 - spent);
              return (
                <Card key={a} tone="inset" pad="3">
                  <Row gap="md" align="center">
                    <Column grow gap="none">
                      <Text size="sm" tone="parch">{ABILITY_NAMES[a]}</Text>
                      <Text size="xs" tone="muted" numeric>{scores[a]}{add ? ` → ${scores[a] + add}` : ''}</Text>
                    </Column>
                    <NumberStepper size="sm" label={`${ABILITY_NAMES[a]} increase`} value={add} min={0} max={Math.max(0, max)} onChange={n => set({ asi: { ...draft.asi, [a]: n } })} />
                  </Row>
                </Card>
              );
            })}
          </Grid>
        </>
      ) : (
        <Grid as="ul" columns={{ xs: 1, sm: 2 }} gap="sm">
          {plan.feats.map(f => {
            const ok = featAllowed(f, c, refs, plan.level);
            const req = featRequirement(f);
            const on = draft.feat === f.id;
            return (
              <ListItem key={f.id}>
                <Card as="button" type="button" tone={on ? 'choiceOn' : 'choice'} pad="3" block textLeft aria-pressed={on} aria-disabled={!ok} onClick={() => ok && set({ feat: f.id })}>
                  <Text as="span" block tone="parch">{f.name}{f.book && <Text as="span" size="xs" tone="muted">{bookTag(f.book)}</Text>}</Text>
                  {(req || !ok) && <Text as="span" block size="xs" tone={ok ? 'muted' : 'enemy'}>{req || 'Already taken'}{ok || !req ? '' : ' (not met, or already taken)'}</Text>}
                  <Text as="span" block size="xs" tone="muted" mt="0.5">{f.description}</Text>
                </Card>
              </ListItem>
            );
          })}
        </Grid>
      )}
      {draft.asiMode === 'feat' && (() => {
        const picked = plan.feats.find(f => f.id === draft.feat);
        return picked && <FeatAbilityPick feat={picked} scores={scores} draft={draft} set={set} />;
      })()}
    </Column>
  );
}

function SpellsStep({ character: c, refs, plan, draft, set }: { character: CharacterData; refs: RefData; plan: LevelPlan; draft: LevelDraft; set: (p: Partial<LevelDraft>) => void }) {
  const prepared = preparedCount(c, refs, plan.level);
  const known = c.spellsKnown.map(id => refs.spells.find(s => s.id === id)).filter(Boolean);
  return (
    <Column gap="lg">
      <Column gap="sm">
        <Label as="p">Spell slots</Label>
        <Row wrap gap="1.5">
          {plan.slotsAfter.map((n, i) => n > 0 && (
            <Chip key={i} numeric tone={n !== plan.slotsBefore[i] ? 'gold' : 'plain'}>{ordinal(i + 1)}: {plan.slotsBefore[i]} → {n}</Chip>
          ))}
        </Row>
        {plan.cls.spellcasting?.style !== 'known' && prepared !== null && plan.maxSpellLevel > 0 && (
          <Text size="xs" tone="muted">You can prepare {prepared} spells a day, up to {ordinal(plan.maxSpellLevel)} level. Prepare them on the Spells tab.</Text>
        )}
      </Column>
      {plan.spellPicks.map(p => (
        <SpellPicks key={p.key} pick={p} chosen={draft.spells[p.key] ?? []} onChange={ids => set({ spells: { ...draft.spells, [p.key]: ids } })} />
      ))}
      {plan.swap && (
        <Column gap="sm">
          <Label as="p">Replace a known spell (optional)</Label>
          <Row wrap gap="sm" align="center">
            <Dropdown<string> width="44" value={draft.swap?.from ?? ''} aria-label="Spell to forget" placeholder="Keep all spells"
              onChange={from => set({ swap: from ? { from, to: draft.swap?.to ?? '' } : undefined })}
              options={[{ value: '', label: 'Keep all spells' }, ...plan.swap.from.map(s => ({ value: s.id, label: `${s.name} (${s.level})` }))]} />
            <Text as="span" size="sm" tone="muted">for</Text>
            <Dropdown<string> width="44" value={draft.swap?.to ?? ''} aria-label="Spell to learn instead" placeholder="Choose a spell" disabled={!draft.swap?.from}
              onChange={to => draft.swap && set({ swap: { ...draft.swap, to } })}
              options={plan.swap.to.map(s => ({ value: s.id, label: `${s.name} (${s.level})` }))} />
          </Row>
        </Column>
      )}
      {!plan.spellPicks.length && !plan.swap && <Text size="sm" tone="muted">No new spells to learn at this level.</Text>}
      {known.length > 0 && <Text size="xs" tone="muted">Known now: {known.map(s => s!.name).join(', ')}.</Text>}
    </Column>
  );
}

function SpellPicks({ pick, chosen, onChange }: { pick: SpellPick; chosen: string[]; onChange: (ids: string[]) => void }) {
  const [q, setQ] = useState('');
  const list = pick.pool.filter(s => s.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Column gap="sm">
      <Label as="p">{pick.label} · choose {pick.required} · {chosen.length} / {pick.required}</Label>
      {pick.required < pick.count && <Text size="xs" tone="muted">The catalogue has only {pick.pool.length} spell(s) that fit.</Text>}
      {pick.pool.length > 8 && <Input placeholder="Filter spells…" value={q} onChange={e => setQ(e.target.value)} aria-label={`Filter ${pick.label}`} />}
      <Box scroll="y" maxHeight="popover">
        <Grid as="ul" columns={{ xs: 1, sm: 2 }} gap="xs">
          {list.map(s => {
            const on = chosen.includes(s.id);
            return (
              <ListItem key={s.id}>
                <PickerOption on={on} onClick={() => onChange(on ? chosen.filter(x => x !== s.id) : chosen.length < pick.required ? [...chosen, s.id] : chosen)}>
                  {s.name} <Text as="span" size="xs" tone="muted">{s.level === 0 ? '· cantrip' : `· L${s.level}`} · {s.school}{bookTag(s.book)}</Text>
                </PickerOption>
              </ListItem>
            );
          })}
        </Grid>
      </Box>
    </Column>
  );
}

function Summary({ before, after, plan, refs }: { before: CharacterData; after: CharacterData | null; plan: LevelPlan; refs: RefData }) {
  const d0 = deriveCharacter(before, refs);
  const d1 = after ? deriveCharacter(after, refs) : null;
  const spell = (id: string) => refs.spells.find(s => s.id === id)?.name ?? id;
  const rec = after?.levels.find(r => r.level === plan.level);
  const rows: [string, ReactNode][] = [
    ['Hit points', d1 ? `${d0.maxHp} → ${d1.maxHp}` : `${d0.maxHp} → ?`],
    ['Proficiency bonus', `${fmtMod(d0.prof)} → ${fmtMod(d1?.prof ?? d0.prof)}`],
  ];
  if (plan.subclass && plan.needsSubclass) rows.push([plan.cls.subclassLabel ?? 'Subclass', plan.subclass.name]);
  rows.push(['New features', plan.features.map(f => f.def.name).join(', ') || 'None']);
  if (rec?.asi) rows.push(['Ability scores', Object.entries(rec.asi).map(([a, n]) => `${a.toUpperCase()} +${n}`).join(', ')]);
  if (rec?.feat) rows.push(['Feat', refs.feats.find(f => f.id === rec.feat)?.name ?? rec.feat]);
  for (const p of plan.optionPicks) if (rec?.options?.[p.feature.id]?.length) rows.push([p.feature.name, rec.options[p.feature.id].map(id => p.available.find(o => o.id === id)?.name ?? id).join(', ')]);
  for (const p of plan.featPicks) if (rec?.featPicks?.[p.feature.id]) rows.push([p.feature.name, refs.feats.find(f => f.id === rec.featPicks![p.feature.id])?.name ?? rec.featPicks[p.feature.id]]);
  if (rec?.masteries?.length) rows.push(['Weapon Mastery', rec.masteries.map(id => refs.equipment.weapons.find(w => w.id === id)?.name ?? id).join(', ')]);
  if (rec?.skills?.length) rows.push(['Skill proficiencies', rec.skills.map(skillName).join(', ')]);
  if (rec?.expertise?.length) rows.push(['Expertise', rec.expertise.map(skillName).join(', ')]);
  if (rec?.learned?.length) rows.push(['Spells learned', rec.learned.map(spell).join(', ')]);
  if (rec?.swap) rows.push(['Spell swapped', `${spell(rec.swap.from)} → ${spell(rec.swap.to)}`]);
  if (d1 && d1.ac !== d0.ac) rows.push(['Armor class', `${d0.ac} → ${d1.ac}`]);
  if (d1 && d1.speed !== d0.speed) rows.push(['Speed', `${d0.speed} → ${d1.speed} ft.`]);
  return (
    <Card tone="inset" pad="4">
      <Grid columns={{ xs: 1, sm: 2 }} gap="sm">
        {rows.map(([k, v]) => (
          <Column key={k} gap="none">
            <Label as="p">{k}</Label>
            <Text size="sm" tone="parch" numeric>{v}</Text>
          </Column>
        ))}
      </Grid>
    </Card>
  );
}
