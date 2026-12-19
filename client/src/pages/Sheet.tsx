// The interactive character sheet. Every number is derived (shared/character.ts); every roll
// goes through the server; every edit autosaves over the socket. Non-owners get a read-only view.
// The level is changed only through Level up (components/LevelUp.tsx) or by removing the top level, so every
// level's choices are recorded in `levels` (shared/levelup.ts).
//
// Layout follows the desktop spec: at 1200px+ the sheet is a fixed three-column body (saves/senses/
// proficiencies | skills | combat strip + tabbed box), with a header and a row of stat tiles above.
// The quick-info and body tracks are a Grid (SHEET_TRACKS): two equal columns of at least 280px, or one when the pane
// is narrower, with the wide track spanning the full width; from 1200px the exact 280 | 280 | 616 tracks. Section titles sit in CardFooter, not headers. Exceptions: the combat card
// labels its sub-sections at their top (they are compact blocks), the tabbed box's tab bar is its
// title, and the HP card's "Hit points" caption sits under its readout (a compact stat block).
// The 1200px breakpoint is container-relative (@container on the wrapper): it follows the width of the
// sheet's pane, so the dock and pop-out variants switch layouts with their panel width, not the viewport.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BedDouble, Coffee, Plus, Search, MapPin, Trash2, X, Zap, ChevronLeft, AppWindow, PanelRight, ArrowUpCircle, Undo2 } from '../ui/icons';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import { bus } from '../lib/bus';
import { api } from '../lib/api';
import { deriveCharacter, findSubclass, classSpells, characterSpellFilter, restFeatureUses } from '../../../shared/character';
import { bookAbbr } from '../../../shared/sources';
import { removeTopLevel, togglePrepared } from '../../../shared/levelup';
import { ABILITIES, ABILITY_NAMES, SKILLS, fmtMod, canLevelUp, slotsRecoverOnShortRest, xpProgress, type Ability } from '../../../shared/rules';
import { LevelUpDialog } from '../components/LevelUp';
import OutsideRulesetBadge from '../components/OutsideRulesetBadge';
import { useDeriveRefs, useOutsideRuleset, useRulesetRefs } from '../lib/ruleset';
import type { CharacterData, ClassDef, Derived, FeatureEntry, FeatureUses, RefData, Ruleset, SpellDef } from '../../../shared/types';
import { roll as rollDice } from '../../../shared/dice';

// At most two equal tracks of at least 280px (one when the grid is narrower than 280 + 12 + 280); `min(…, 100%)` keeps a
// track inside a pane narrower than 280px. From 1200px the class below sets the snapshot's tracks: 280 + 12 + 280 + 12 + 616.
const SHEET_TRACKS = 'repeat(auto-fit, minmax(min(100%, max(280px, calc((100% - 0.75rem) / 2))), 1fr))';
const SHEET_TRACKS_1200 = '@[1200px]:grid-cols-[280px_280px_616px]';
// The 616px track spans every column below 1200px and takes the third track from 1200px.
const WIDE_TRACK = 'col-span-full @[1200px]:col-span-1';
import {
  Box, Button, Card, Chip, Column, ConfirmButton, EmptyState, Field, Grid, ImageUpload, Input, Label, LinkButton, LineBreak,
  List, ListItem, NumberStepper, Dropdown, Row, Segmented, StatTile, Tab, Table, TableBody, TableCell, TableHead,
  TableHeaderCell, TableRow, Text, TextButton, Textarea, Toolbar, CardFooter,
  AttackHeader, ArmorTile, ConditionList, ConditionPopover, DeathSaves, HitPointsCard, InitiativeTile, InspirationMark,
  InventoryRow, PickerOption, ProfileGroup, RollChip, ScoreBadge, SenseList, SenseRow, SheetCard, SheetPanel,
  SheetSection, SheetTabBar, SkillHeader, SkillRow, SlotLevel, SavePill, SavesGrid, SpellDisclosure, SpellFilter,
  TileLabel, TileValue, CombatStrip, FieldAndAction, FeatureRow, FeatureHead, FeatureDisclosure, FeatureUsage, UsePips,
  Page, PageBody,
} from '../ui';
import { characterDrop, matchEquipment, uid } from '../lib/rules-ui';
import { popOutSheet } from '../lib/windows';

type Mode = 'normal' | 'advantage' | 'disadvantage';
type SheetTab = 'actions' | 'spells' | 'inventory' | 'features' | 'background' | 'notes';

const SHEET_TABS: { id: SheetTab; label: string }[] = [
  { id: 'actions', label: 'Actions' },
  { id: 'spells', label: 'Spells' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'features', label: 'Features & Traits' },
  { id: 'background', label: 'Background' },
  { id: 'notes', label: 'Notes' },
];

export default function Sheet({ charId, variant = 'page' }: { charId?: number; variant?: 'page' | 'dock' | 'window' }) {
  const params = useParams();
  const campaignStoreId = useStore(s => s.campaign?.id);
  const cid = Number(params.campaignId ?? campaignStoreId);
  const id = Number(charId ?? params.charId);
  const openSheetInDock = useStore(s => s.openSheetInDock);
  const identity = useStore(s => s.identity)!;
  // Full refs for every derived value and lookup (R2); `offers` only for the pickers (spells, items, conditions).
  const refs = useDeriveRefs();
  const characters = useStore(s => s.characters);
  const scene = useStore(s => s.scene);
  const showToast = useStore(s => s.showToast);
  const navigate = useNavigate();
  const rec = characters.find(c => c.id === id);
  const gm = identity.role === 'gm';
  const canEdit = !!rec && (gm || rec.owner === identity.name);

  const [draft, setDraft] = useState<CharacterData | null>(rec?.data ?? null);
  const offers = useRulesetRefs(draft);
  const { ruleset, outside } = useOutsideRuleset();
  const [mode, setMode] = useState<Mode>('normal');
  const [tab, setTab] = useState<SheetTab>('actions');
  const [spellFilter, setSpellFilter] = useState<'all' | 'prepared'>('all');
  const [condOpen, setCondOpen] = useState(false);
  const [levelUpOpen, setLevelUpOpen] = useState(false);
  const condRef = useRef<HTMLDivElement>(null);
  const condBtnRef = useRef<HTMLButtonElement>(null);
  const tabsId = useId();
  const dirty = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  // Conditions popover dismisses on Escape or a pointer press outside its container.
  useEffect(() => {
    if (!condOpen) return;
    // Escape closes the popover and hands focus back to the button that opened it.
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setCondOpen(false); condBtnRef.current?.focus(); } };
    const onPointer = (e: MouseEvent) => { if (!condRef.current?.contains(e.target as Node)) setCondOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
    };
  }, [condOpen]);

  // Adopt server state unless the user is mid-edit. XP changes only on the server (xp:award), so it is taken even
  // mid-edit; the pending save's stale XP is ignored by the server.
  useEffect(() => {
    if (!rec) return;
    if (!dirty.current) setDraft(rec.data);
    else setDraft(d => (d && d.xp !== rec.data.xp ? { ...d, xp: rec.data.xp } : d));
  }, [rec?.updatedAt, rec?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // The server refused a save (e.g. a level the stored XP does not allow): show the stored record again. A newer
  // edit still waiting to go out is left alone; it is sent next and, if refused too, rolls back then.
  useEffect(() => bus.on('character:saveRefused', () => {
    if (dirty.current) return;
    const stored = useStore.getState().characters.find(c => c.id === id);
    if (stored) setDraft(stored.data);
  }), [id]);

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

  if (!refs || !offers) {
    const loading = <Box pad="2xl"><Text tone="muted">Loading rules…</Text></Box>;
    return variant === 'page'
      ? <Page><PageBody>{loading}</PageBody></Page>
      : loading;
  }
  if (!rec || !draft) {
    const notFound = (
      <Box pad="2xl">
        <EmptyState icon={<Search size="lg" />} title="Character not found">It may have been deleted.</EmptyState>
        <Box mt="lg" textCenter>
          <LinkButton to={`/c/${cid}/characters`}><ChevronLeft size="sm" /> Back to the roster</LinkButton>
        </Box>
      </Box>
    );
    return variant === 'page' ? (
      <Page>
        <PageBody>{notFound}</PageBody>
      </Page>
    ) : notFound;
  }

  const d: Derived = deriveCharacter(draft, refs);
  const cls = refs.classes.find(c => c.id === draft.className) ?? refs.classes[0];
  const background = refs.backgrounds.find(b => b.id === draft.background);
  const subclass = findSubclass(cls, draft.subclass);
  const subclassName = subclass?.name;
  // Picks outside the campaign ruleset, named in the header (spells are marked in their own rows).
  const outsidePicks = ruleset ? [
    ...[refs.races.find(r => r.id === draft.race), cls, subclass, background].filter(x => x && outside(x.id)).map(x => x!.name),
    ...[...new Set(draft.levels.flatMap(l => [l.feat, ...Object.values(l.featPicks ?? {})]))].filter(id => outside(id))
      .map(id => refs.feats.find(f => f.id === id)?.name ?? id!),
  ] : [];
  const roll = (expression: string, label: string, mm: Mode = mode) => live.roll({ expression, label, mode: mm });
  const check = (ab: Ability, label?: string) => roll(`1d20${fmtMod(d.checks[ab])}`, label ?? `${ABILITY_NAMES[ab]} check`);
  const save = (ab: Ability) => roll(`1d20${fmtMod(d.saves[ab].value)}`, `${ABILITY_NAMES[ab]} save`);
  const skill = (sid: string) => {
    const s = SKILLS.find(x => x.id === sid)!;
    roll(`1d20${fmtMod(d.skills[sid].value)}`, `${s.name} (${s.ability.toUpperCase()})`);
  };

  const dropTheTable = () => {
    if (!scene) return showToast('Open a scene on the Table first.', 'error');
    const p = characterDrop(rec, refs);
    live.upsertToken(scene.id, { id: '', kind: 'pc', name: p.name, x: scene.mapWidth / 2 - 35, y: scene.mapHeight / 2 - 35, size: 1, faction: 'ally', hp: p.hp, maxHp: p.maxHp, conditions: [], portrait: p.portrait, refId: p.refId, hidden: false, layer: 'token' });
    showToast(`${p.name} placed on the map.`);
  };

  // ---- rests ------------------------------------------------------------------------
  const longRest = () => {
    const recover = Math.max(1, Math.floor(draft.level / 2));
    patch({
      hpCurrent: d.maxHp, hpTemp: 0, hitDiceUsed: Math.max(0, draft.hitDiceUsed - recover),
      slotsUsed: Array(9).fill(0), exhaustion: Math.max(0, draft.exhaustion - 1),
      deathSaves: { successes: 0, failures: 0 }, conditions: draft.conditions.filter(c => c !== 'unconscious'),
      featureUses: restFeatureUses(draft, refs, 'long'),
    });
    showToast(`${draft.name || 'The hero'} takes a long rest.`);
  };
  const shortRest = (spend: number) => {
    let healed = 0;
    let used = draft.hitDiceUsed;
    for (let i = 0; i < spend; i++) {
      if (used >= draft.level) break;
      const r = rollDice(`1d${d.hitDice.die}${fmtMod(d.mods.con)}`);
      healed += Math.max(1, r.total);
      used += 1;
    }
    // Pact magic and Visceral Surge come back on a short rest; other slots do not.
    const slotsUsed = slotsRecoverOnShortRest(cls.caster) ? Array(9).fill(0) : draft.slotsUsed;
    patch({ hpCurrent: Math.min(d.maxHp, draft.hpCurrent + healed), hitDiceUsed: used, slotsUsed, featureUses: restFeatureUses(draft, refs, 'short') });
    showToast(spend ? `Short rest: healed ${healed}.` : 'Short rest: no hit dice left to spend.');
  };

  // ---- inventory ----------------------------------------------------------------------
  const inv = draft.inventory;
  const setInv = (next: typeof inv) => patch({ inventory: next });
  const addFromCatalogue = (kind: 'weapon' | 'armor' | 'gear', refId: string) => {
    const name = (kind === 'weapon' ? refs.equipment.weapons : kind === 'armor' ? refs.equipment.armor : refs.equipment.gear).find(x => x.id === refId)?.name ?? refId;
    setInv([...inv, matchEquipment(name, refs.equipment)]);
  };

  // ---- spells -------------------------------------------------------------------------
  // Always-prepared spells (FeatureDef.alwaysPrepared) are listed and prepared without being picked;
  // a feature the character has grants them, so they never get the outside-ruleset badge.
  const alwaysPrepared = new Set(d.spellcasting?.alwaysPrepared ?? []);
  const isPrepared = (id: string) => alwaysPrepared.has(id) || draft.spellsPrepared.includes(id);
  const knownSpells = [...new Set([...draft.spellsKnown, ...alwaysPrepared])].map(id => refs.spells.find(s => s.id === id)).filter((s): s is SpellDef => !!s);
  const masteryName = (m: string) => refs.options.find(g => g.id === 'weapon-mastery')?.options.find(o => o.id === m)?.name ?? m;
  const slots = d.spellcasting?.slots ?? [];
  const slotsLeft = d.spellcasting?.slotsLeft ?? [];
  const castSpell = (s: SpellDef, level: number) => {
    if (s.level === 0) return;
    const idx = level - 1;
    if ((draft.slotsUsed[idx] ?? 0) >= (slots[idx] ?? 0)) return showToast(`No level ${level} slots left.`, 'error');
    const used = [...draft.slotsUsed]; used[idx] = (used[idx] ?? 0) + 1;
    patch({ slotsUsed: used });
  };

  // Spent uses of a limited-use feature; zero drops the key so the record stays small.
  const setFeatureUses = (fid: string, used: number) => {
    const next = { ...(draft.featureUses ?? {}) };
    if (used > 0) next[fid] = used; else delete next[fid];
    patch({ featureUses: next });
  };

  const activeConditions = draft.conditions.map(id => refs.conditions.find(c => c.id === id)).filter(Boolean) as typeof refs.conditions;
  const passive = (sid: string) => 10 + d.skills[sid].value;

  // ---- tab bodies (scroll region of the primary box) -----------------------------------
  const tabBody = () => {
    switch (tab) {
      case 'actions':
        return (
          <Box column gap="sm">
            <AttackHeader>
              <Label as="h3">Attacks</Label>
              {d.spellcasting && <Text as="span" size="xs" tone="muted" numeric>Spell attack {fmtMod(d.spellcasting.attack)} · DC {d.spellcasting.saveDc}</Text>}
            </AttackHeader>
            {d.attacks.length === 0 ? (
              <Text size="sm" tone="muted">Equip a weapon to attack with it.</Text>
            ) : (
              <Box scroll="x">
                <Table>
                  <TableHead>
                    <TableRow variant="head">
                      <TableHeaderCell>Attack</TableHeaderCell>
                      <TableHeaderCell width="sm">Range</TableHeaderCell>
                      <TableHeaderCell width="xs" center>Hit</TableHeaderCell>
                      <TableHeaderCell width="md">Damage</TableHeaderCell>
                      <TableHeaderCell width="lg" last>Notes</TableHeaderCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {d.attacks.map(a => (
                      <TableRow key={a.id} variant="body">
                        <TableCell tone="parch">{a.name}</TableCell>
                        <TableCell size="xs" tone="muted" numeric>{a.range}</TableCell>
                        <TableCell center>
                          <RollChip kind="attack" onClick={() => roll(`1d20${fmtMod(a.bonus)}`, `${a.name} attack`)} aria-label={`${a.name} attack ${fmtMod(a.bonus)}`}>{fmtMod(a.bonus)}</RollChip>
                        </TableCell>
                        <TableCell>
                          <RollChip kind="damage" onClick={() => roll(a.damage, `${a.name} damage (${a.damageType})`)} aria-label={`${a.name} damage ${a.damage}`}>
                            {a.damage} <Text as="span" size="xs" tone="muted">{a.damageType}</Text>
                          </RollChip>
                        </TableCell>
                        <TableCell last size="xs" tone="muted">
                          {[a.finesse ? 'Finesse' : '', a.mastery ? `Mastery: ${masteryName(a.mastery)}` : ''].filter(Boolean).join(' · ')}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>
            )}
          </Box>
        );

      case 'spells':
        if (!d.spellcasting) return <Text size="sm" tone="muted">This character has no spellcasting.</Text>;
        return (
          <Box column gap="md">
            <Row wrap gap="xs">
              <Chip tone="gold">Attack {fmtMod(d.spellcasting.attack)}</Chip>
              <Chip tone="gold">DC {d.spellcasting.saveDc}</Chip>
              <Chip>{d.spellcasting.ability.toUpperCase()}</Chip>
            </Row>
            <Row wrap gap="xs" align="stretch" role="group" aria-label="Spell slots">
              {slots.map((max, i) => max > 0 && (
                <SlotLevel key={i} level={i + 1} max={max} used={draft.slotsUsed[i] ?? 0} left={slotsLeft[i]}
                  onToggle={(k, wasUsed) => { const u = [...draft.slotsUsed]; u[i] = wasUsed ? k : k + 1; patch({ slotsUsed: u }); }} />
              ))}
            </Row>
            <SpellPicker known={draft.spellsKnown} cls={cls} character={draft} refs={refs} allSpells={offers.spells} ruleset={ruleset} onChange={ids => patch({ spellsKnown: ids, spellsPrepared: ids })} />
            <List gap="xs">
              {knownSpells
                .filter(s => spellFilter === 'all' || isPrepared(s.id))
                .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
                .map(s => (
                  <SpellRow key={s.id} spell={s} mod={d.spellcasting!.attack} dc={d.spellcasting!.saveDc} slotsLeft={slotsLeft}
                    onCast={(lvl) => castSpell(s, lvl)} onRoll={(expr, label) => roll(expr, label)}
                    onRemove={() => patch({ spellsKnown: draft.spellsKnown.filter(x => x !== s.id), spellsPrepared: draft.spellsPrepared.filter(x => x !== s.id) })}
                    prepared={isPrepared(s.id)} outsideOf={outside(s.id) && !alwaysPrepared.has(s.id) ? ruleset : undefined}
                    onPrepare={() => patch({ spellsPrepared: togglePrepared(draft, refs, s.id) })} />
                ))}
            </List>
          </Box>
        );

      case 'inventory':
        return (
          <Box column gap="sm">
            <Row wrap gap="sm">
              <Label as="span">Carried</Label>
              <Chip numeric tone={d.encumbrance !== 'none' ? 'enemy' : 'plain'}>{d.weight} / {d.carryCapacity} lb{d.encumbrance !== 'none' ? ` · ${d.encumbrance}` : ''}</Chip>
            </Row>
            <Box measure="md">
              <Grid columns={5} gap="xs" role="group" aria-label="Currency">
                {(['cp', 'sp', 'ep', 'gp', 'pp'] as const).map(k => (
                  <Card as="label" key={k} surface="inset" textCenter>
                    <Label as="span" block mb="xs">{k}</Label>
                    <Input type="number" min={0} numeric variant="currency" value={draft.currency[k]} onChange={e => patch({ currency: { ...draft.currency, [k]: Math.max(0, Number(e.target.value) || 0) } })} aria-label={k.toUpperCase()} />
                  </Card>
                ))}
              </Grid>
            </Box>
            <List gap="xs">
              {inv.length === 0 && <ListItem size="sm" tone="muted">Nothing carried yet. Add equipment below.</ListItem>}
              {inv.map((it, i) => (
                <InventoryRow key={it.uid}>
                  {(it.kind === 'weapon' || it.kind === 'armor') && (
                    <Chip as="button" tone={it.equipped ? 'gold' : 'plain'} aria-pressed={it.equipped} onClick={() => setInv(inv.map((x, j) => j === i ? { ...x, equipped: !x.equipped } : x))}>{it.equipped ? 'equipped' : 'stowed'}</Chip>
                  )}
                  {/* An explicit 8rem basis: the name truncates instead of pushing the controls down, until 8rem no longer fits. */}
                  <Column as="span" grow basis="8rem">
                    <Text as="span" truncate tone="parch">{it.name}</Text>
                  </Column>
                  <Text as="span" size="xs" tone="muted" numeric nowrap>{(it.weight * it.qty).toFixed(1)} lb</Text>
                  <NumberStepper label={`Quantity of ${it.name}`} value={it.qty} min={1} max={99} onChange={n => setInv(inv.map((x, j) => j === i ? { ...x, qty: n } : x))} />
                  <ConfirmButton variant="ghost" size="sm" label={`Drop ${it.name}`} idle={<Trash2 size="sm" />} armed="Drop?" onConfirm={() => setInv(inv.filter((_, j) => j !== i))} />
                </InventoryRow>
              ))}
            </List>
            <AddItem onAdd={addFromCatalogue} onCustom={(name) => setInv([...inv, { uid: uid(), name, kind: 'custom', qty: 1, weight: 0, equipped: false }])} refs={offers} />
          </Box>
        );

      case 'features':
        // Class, subclass, feat, racial and background features (shared/character.ts), each a collapsible row.
        return (
          <List gap="xs">
            {d.features.map(f => <FeatureItem key={f.id} feature={f} onUses={n => setFeatureUses(f.id, n)} />)}
            {!d.features.length && <ListItem size="sm" tone="muted">Nothing recorded.</ListItem>}
          </List>
        );

      case 'background':
        return (
          <Box column gap="md">
            <Text size="sm" tone="muted">{background ? <><Text as="span" tone="parch">{background.name}</Text> · {background.feature}</> : 'No background chosen.'}</Text>
            <Grid columns={{ xs: 1, sm: 2 }} gap="sm">
              {(['traits', 'ideals', 'bonds', 'flaws'] as const).map(k => (
                <Field key={k} label={k}>
                  <Textarea size="sm" value={draft.personality[k]} onChange={e => patch({ personality: { ...draft.personality, [k]: e.target.value } })} maxLength={600} />
                </Field>
              ))}
            </Grid>
          </Box>
        );

      case 'notes':
        return (
          <Field label="Notes">
            <Textarea size="lg" value={draft.notes} onChange={e => patch({ notes: e.target.value })} maxLength={4000} />
          </Field>
        );
    }
  };

  const abilityTile = (a: Ability) => (
    <StatTile key={a} onClick={() => check(a)} aria-label={`${ABILITY_NAMES[a]} check ${fmtMod(d.checks[a])}`}
      top={<TileLabel>{a.toUpperCase()}</TileLabel>}
      value={<TileValue>{fmtMod(d.mods[a])}</TileValue>}
      badge={<ScoreBadge value={d.scores[a]} />} />
  );

  const sheetContent = (
    <>
      {levelUpOpen && canEdit && (
        <LevelUpDialog character={draft} refs={refs} onClose={() => setLevelUpOpen(false)}
          onConfirm={next => { commit(next); setLevelUpOpen(false); showToast(`${next.name || 'The hero'} reached level ${next.level}.`); }} />
      )}
      <Box as="fieldset" disabled={!canEdit} column gap="md">

        {/* ---------- Header: portrait, name, level, XP, rests. Row 1 is 100px, the header's height. ---------- */}
        <Card>
          <Row wrap>
            <Portrait size="sm" url={draft.portrait} disabled={!canEdit} onChange={url => patch({ portrait: url })} />
            {/* An explicit 12rem basis, not the name input's default width: the name wraps below the portrait only when 12rem does not fit beside it. */}
            <Column grow basis="12rem" gap="xs">
              <Input variant="title" value={draft.name} onChange={e => patch({ name: e.target.value })} aria-label="Character name" maxLength={60} />
              <Text size="sm" tone="muted" capitalize>{draft.race} · {cls.name} {draft.level}{subclassName ? ` (${subclassName})` : ''}{background ? ` · ${background.name}` : ''}</Text>
              {ruleset && outsidePicks.length > 0 && (
                <Row wrap gap="xs">{outsidePicks.map(n => <OutsideRulesetBadge key={n} ruleset={ruleset} name={n} />)}</Row>
              )}
            </Column>
            <Row wrap gap="md">
              <Field label="Level" group>
                <Row gap="xs">
                  <Chip numeric>{draft.level}</Chip>
                  {/* Players see it only with the XP for the next level (the server enforces the same rule); the GM can
                      always level, and sees it gold once the XP is there. */}
                  {(gm || (canEdit && canLevelUp(draft.level, draft.xp))) && (
                    <Button size="sm" variant={canLevelUp(draft.level, draft.xp) ? 'primary' : 'default'} onClick={() => draft.level >= 20 ? showToast('Level 20 is the highest level.', 'error') : setLevelUpOpen(true)}><ArrowUpCircle size="sm" /> Level up</Button>
                  )}
                  {draft.level > 1 && (
                    <ConfirmButton variant="ghost" size="sm" label={`Remove level ${draft.level}`} idle={<Undo2 size="sm" />} armed={`Remove level ${draft.level}?`}
                      onConfirm={() => { commit(removeTopLevel(draft, refs)); showToast(`Removed level ${draft.level}.`); }} />
                  )}
                </Row>
              </Field>
              <XpBar xp={draft.xp} level={draft.level} />
            </Row>
            <Row wrap gap="xs">
              {/* Actions stay enabled and explain a refusal in a toast, so nothing is disabled without a reason. */}
              <Button size="sm" onClick={dropTheTable}><MapPin size="sm" /> Place on map</Button>
              <Label as="span" className="mr-1">Hit dice</Label>
              <Chip numeric title="Hit dice remaining">{d.hitDice.remaining} / {d.hitDice.total} d{d.hitDice.die}</Chip>
              {/* With no hit dice left the rest still recovers short-rest features (and pact slots); it just heals nothing. */}
              <Button size="sm" onClick={() => shortRest(d.hitDice.remaining < 1 ? 0 : 1)}><Coffee size="sm" /> Short rest</Button>
              <Button size="sm" onClick={longRest}><BedDouble size="sm" /> Long rest</Button>
            </Row>
          </Row>
        </Card>

        {/* ---------- Quick info: abilities, proficiency, speed, inspiration, hit points. At 1200px+ it matches the snapshot:
            abilities 1-3 and 4-6 on 280px tracks, then a 616px track with proficiency/speed/inspiration and HitPoints at its
            right edge. The tracks are 12px apart (gap md): 280 + 12 + 280 + 12 + 616 = 1200. Every StatTile is a fixed 85px
            wide (three tiles and two gaps, 279px, fit a 280px track) and 95px tall, so tiles match everywhere and rows stay level.
            Below 1200px the grid has two equal tracks (one on a narrow pane) and the third track spans the full width, so
            nothing overflows a narrow window. Below 1200px the HP card is full width, so it wraps below the third track's tiles. Every tile row is justify-around, so each tile sits in
            the middle of its share of the row (gap md stays the minimum spacing). ---------- */}
        <Grid role="group" aria-label="Quick info" gap="md" tracks={SHEET_TRACKS} className={SHEET_TRACKS_1200}>
          <Row justify="space-around" gap="md">
            {ABILITIES.slice(0, 3).map(abilityTile)}
          </Row>
          <Row justify="space-around" gap="md">
            {ABILITIES.slice(3).map(abilityTile)}
          </Row>
          <Row wrap gap="md" align="stretch" className={WIDE_TRACK}>
            <Row grow justify="space-around" gap="md">
              <StatTile
                top={<TileLabel>Proficiency</TileLabel>}
                value={<TileValue>{fmtMod(d.prof)}</TileValue>}
                bottom={<Label as="span" size="tile" leading="none" tone="parch">Bonus</Label>} />
              <StatTile
                top={<TileLabel>Walking</TileLabel>}
                value={<TileValue>{d.speed}<Text as="span" size="xs" tone="muted"> ft.</Text></TileValue>}
                bottom={<Label as="span" size="tile" leading="none" tone="parch">Speed</Label>} />
              <StatTile selected={draft.inspiration} onClick={() => patch({ inspiration: !draft.inspiration })}
                top={<InspirationMark on={draft.inspiration} />}
                bottom={<Label as="span" size="tile" center tone="parch" className="leading-[11px]">Heroic<LineBreak />Inspiration</Label>} />
            </Row>
            <HitPoints current={draft.hpCurrent} max={d.maxHp} temp={draft.hpTemp} onChange={patch} />
          </Row>
        </Grid>

        {/* ---------- Body: the same tracks as quick info. From 1200px the body takes the fieldset's remaining height
            (`grow min-h-0`) and its single row is that height (`minmax(0, 1fr)`), so each column is exactly the body's
            height and its lists scroll inside it. Below 1200px rows size to their content. ---------- */}
        <Grid gap="md" tracks={SHEET_TRACKS} className={`${SHEET_TRACKS_1200} grow min-h-0 @[1200px]:grid-rows-[minmax(0,1fr)]`}>
          {/* ---------- Column A: saving throws, senses, proficiencies & training. Stacked with the gap-3 token (12px). ---------- */}
          <Column gap="md" className="min-h-0">
            <SheetCard slot="saves">
              <SavesGrid>
                {ABILITIES.map(a => (
                  <SavePill key={a} ability={a} value={fmtMod(d.saves[a].value)} proficient={d.saves[a].proficient} onClick={() => save(a)}
                    aria-label={`${ABILITY_NAMES[a]} save ${fmtMod(d.saves[a].value)}, ${d.saves[a].proficient ? 'proficient' : 'not proficient'}`} />
                ))}
              </SavesGrid>
              <Text size="xs" tone="muted" center mt="md">Click a save to roll it.</Text>
              <CardFooter>Saving throws</CardFooter>
            </SheetCard>

            <SheetCard slot="senses">
              <SenseList>
                {([['Perception', d.passivePerception], ['Investigation', passive('investigation')], ['Insight', passive('insight')]] as const).map(([name, value]) => (
                  <SenseRow key={name} name={name} value={String(value)} />
                ))}
              </SenseList>
              <CardFooter>Senses</CardFooter>
            </SheetCard>

            <SheetCard slot="proficiencies">
              <Box grow scroll="y" column gap="sm">
                <ProfileGroup label="Armor" items={d.armorProfs} />
                <ProfileGroup label="Weapons" items={cls.weapons} />
                <ProfileGroup label="Tools" items={draft.toolProfs} />
                <ProfileGroup label="Languages" items={draft.languages} />
              </Box>
              <CardFooter>Proficiencies & training</CardFooter>
            </SheetCard>
          </Column>

          {/* ---------- Column B: skills ---------- */}
          <Column className="min-h-0">
            <SheetCard slot="skills">
              <Box mb="xs">
                <Row justify="end">
                  <Segmented size="sm" label="Roll mode for checks" value={mode} onChange={setMode} options={[
                    { value: 'normal', label: 'Normal' },
                    { value: 'advantage', label: 'Adv' },
                    { value: 'disadvantage', label: 'Dis' },
                  ]} />
                </Row>
              </Box>
              <SkillHeader />
              <Box as="ul" grow scroll="y">
                {SKILLS.map(s => {
                  const v = d.skills[s.id];
                  return (
                    <SkillRow key={s.id} name={s.name} ability={s.ability} proficient={v.proficient} expertise={v.expertise} valueText={fmtMod(v.value)}
                      onProficiency={() => {
                        const profs = new Set(draft.skillProfs);
                        v.proficient ? profs.delete(s.id) : profs.add(s.id);
                        patch({ skillProfs: [...profs], skillExpertise: draft.skillExpertise.filter(x => x !== s.id || profs.has(s.id)) });
                      }}
                      onExpertise={() => {
                        const ex = new Set(draft.skillExpertise);
                        v.expertise ? ex.delete(s.id) : ex.add(s.id);
                        patch({ skillExpertise: [...ex] });
                      }}
                      onRoll={() => skill(s.id)} />
                  );
                })}
              </Box>
              <Text size="xs" tone="muted" center mt="sm">Click a dot to toggle proficiency.</Text>
              <CardFooter>Skills</CardFooter>
            </SheetCard>
          </Column>

          {/* ---------- Column C: combat strip + tabbed primary box. The strip's cards and the box below use the gap-3 token, and the strip starts on the column edge. ---------- */}
          <Column gap="md" className={`${WIDE_TRACK} min-h-0`}>
            <CombatStrip>
              <InitiativeTile value={fmtMod(d.initiative)} onRoll={() => roll(`1d20${fmtMod(d.initiative)}`, 'Initiative')} aria-label={`Roll initiative ${fmtMod(d.initiative)}`} />
              <ArmorTile ac={d.ac} source={d.acSource} />
              <SheetCard slot="combat">
                <SheetSection wideScroll>
                  <TileLabel>Exhaustion &amp; death</TileLabel>
                  <Row wrap justify="space-between" gap="sm">
                    <Text as="span" size="xs" tone="muted">Exhaustion</Text>
                    <NumberStepper label="Exhaustion level" value={draft.exhaustion} min={0} max={6} onChange={n => patch({ exhaustion: n })} />
                  </Row>
                  {draft.hpCurrent === 0 && (
                    <DeathSaves successes={draft.deathSaves.successes} failures={draft.deathSaves.failures}
                      onChange={(kind, value) => patch({ deathSaves: { ...draft.deathSaves, [kind]: value } })}
                      onRoll={() => roll('1d20', 'Death save')} />
                  )}
                </SheetSection>
                <SheetSection relative ref={condRef}>
                  <Row justify="space-between">
                    <TileLabel>Conditions</TileLabel>
                    <TextButton ref={condBtnRef} aria-expanded={condOpen} onClick={() => setCondOpen(o => !o)}>{condOpen ? 'Done' : 'Add active conditions'}</TextButton>
                  </Row>
                  <ConditionList>
                    {activeConditions.length === 0 && <Text as="span" size="xs" tone="muted">None</Text>}
                    {activeConditions.map(c => <Chip key={c.id} tone="gold" title={c.description}>{c.name}</Chip>)}
                  </ConditionList>
                  {condOpen && (
                    <ConditionPopover label="Conditions">
                      {offers.conditions.map(c => {
                        const on = draft.conditions.includes(c.id);
                        return <Chip key={c.id} as="button" type="button" aria-pressed={on} title={c.description} onClick={() => patch({ conditions: on ? draft.conditions.filter(x => x !== c.id) : [...draft.conditions, c.id] })} selected={on}>{c.name}</Chip>;
                      })}
                    </ConditionPopover>
                  )}
                </SheetSection>
              </SheetCard>
            </CombatStrip>

            {/* Tabbed primary box: fixed tab bar and chip row, one scroll region */}
            <SheetCard slot="tabs">
              <SheetTabBar label="Character sections">
                {SHEET_TABS.map(t => (
                  <Tab key={t.id} variant="underline" id={`${tabsId}-tab-${t.id}`} selected={tab === t.id} aria-controls={`${tabsId}-panel`} onSelect={() => setTab(t.id)}>{t.label}</Tab>
                ))}
              </SheetTabBar>
              {tab === 'spells' && d.spellcasting && (
                <SpellFilter label="Spell filter">
                  {(['all', 'prepared'] as const).map(f => (
                    <Chip key={f} as="button" type="button" tone={spellFilter === f ? 'gold' : 'plain'} aria-pressed={spellFilter === f} onClick={() => setSpellFilter(f)}>{f === 'all' ? 'All' : 'Prepared'}</Chip>
                  ))}
                </SpellFilter>
              )}
              <SheetPanel id={`${tabsId}-panel`} labelledBy={`${tabsId}-tab-${tab}`}>
                {tabBody()}
              </SheetPanel>
            </SheetCard>
          </Column>
        </Grid>
      </Box>
    </>
  );

  if (variant === 'page') {
    return (
      <Page>
        <PageBody>
          <Column>
          <Row justify="space-between" className="pb-2">
            <Row>
              <LinkButton size="sm" to={`/c/${cid}/characters`}><ChevronLeft size="sm" /> Roster</LinkButton>
              {!canEdit && (
                <Text role="status" size="sm" tone="muted">Read-only: only the owner or the GM can edit this sheet.</Text>
              )}
            </Row>
            <Row>
              <Button size="sm" onClick={() => openSheetInDock(id)}><PanelRight size="sm" /> Open to the side</Button>
              <Button size="sm" onClick={() => popOutSheet(cid, id)}><AppWindow size="sm" /> Pop out</Button>
            </Row>
          </Row>
          {sheetContent}
          </Column>
        </PageBody>
      </Page>
    );
  }

  return <Box container minWidth0>{sheetContent}</Box>;
}

// ------------------------------------------------------------------------------------

/** Portrait upload. The page owns the upload and its busy state; the frame and caption come from the library. */
function Portrait({ url, onChange, disabled, size }: { url: string | null; onChange: (u: string | null) => void; disabled: boolean; size: 'sm' | 'md' }) {
  const [busy, setBusy] = useState(false);
  const showToast = useStore(s => s.showToast);
  return (
    <ImageUpload src={url} size={size} disabled={disabled} busy={busy} label={busy ? 'Uploading…' : 'Portrait'}
      onFile={async file => {
        setBusy(true);
        try { const { url: u } = await api.upload(file); onChange(u); } catch (err) { showToast((err as Error).message, 'error'); } finally { setBusy(false); }
      }} />
  );
}

/** Hit points. The page clamps and saves; the card shows the readout and the controls. */
function HitPoints({ current, max, temp, onChange }: { current: number; max: number; temp: number; onChange: (p: Partial<CharacterData>) => void }) {
  const [amount, setAmount] = useState(1);
  const pct = max > 0 ? current / max : 0;
  const tone = pct > 0.5 ? 'parch' : pct > 0.25 ? 'gold' : 'enemy';
  const heal = () => onChange({ hpCurrent: Math.max(current, Math.min(max, current + amount)) });
  // Damage lowers current hit points only; temporary hit points are edited in their own field.
  const hurt = () => onChange({ hpCurrent: Math.max(0, current - amount) });
  const step = (delta: number) => onChange({ hpCurrent: Math.max(0, Math.min(max, current + delta)) });
  return (
    <HitPointsCard current={current} max={max} temp={temp} amount={amount} tone={tone}
      onAmount={n => setAmount(Math.max(0, n))} onHeal={heal} onHurt={hurt} onStep={step}
      onCurrent={n => onChange({ hpCurrent: Math.max(0, Math.min(max, n)) })}
      onTemp={n => onChange({ hpTemp: Math.max(0, n) })} />
  );
}

function SpellPicker({ known, cls, character, refs, allSpells, ruleset, onChange }: { known: string[]; cls: ClassDef; character: CharacterData; refs: RefData; allSpells: SpellDef[]; ruleset?: Ruleset; onChange: (ids: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [level, setLevel] = useState<number | 'all'>('all');
  const onList = useMemo(() => characterSpellFilter(character, refs, cls), [character, refs, cls]);
  const list = useMemo(() => classSpells(allSpells, cls, onList, ruleset)
    .filter(s => (level === 'all' ? true : s.level === level))
    .filter(s => s.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)), [allSpells, cls, onList, ruleset, q, level]);
  if (!open) return <Button size="sm" block onClick={() => setOpen(true)}><Plus size="sm" /> Add spells to your list</Button>;
  return (
    <Card surface="inset" column gap="sm">
      <Row gap="sm" align="stretch">
        <Input grow placeholder="Search class spells" value={q} onChange={e => setQ(e.target.value)} aria-label="Search class spells" />
        <Dropdown<'all' | number> width="28" value={level} onChange={setLevel} aria-label="Spell level"
          options={[{ value: 'all', label: 'All levels' }, ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(l => ({ value: l, label: l === 0 ? 'Cantrip' : `Level ${l}` }))]} />
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)} aria-label="Close spell picker"><X size="sm" /></Button>
      </Row>
      <Box scroll="both" maxHeight="picker">
        <Grid as="ul" columns={{ xs: 1, sm: 2 }} gap="xs">
          {list.map(s => {
            const on = known.includes(s.id);
            return (
              <ListItem key={s.id}>
                <PickerOption on={on} onClick={() => onChange(on ? known.filter(x => x !== s.id) : [...known, s.id])}>
                  {s.name} <Text as="span" size="xs" tone="muted">{s.level === 0 ? '· cantrip' : `· L${s.level}`}{s.book ? ` · ${bookAbbr(s.book)}` : ''}</Text>
                </PickerOption>
              </ListItem>
            );
          })}
        </Grid>
      </Box>
    </Card>
  );
}

function SpellRow({ spell: s, mod, dc, slotsLeft, onCast, onRoll, onRemove, prepared, onPrepare, outsideOf }: {
  spell: SpellDef; mod: number; dc: number; slotsLeft: number[]; onCast: (lvl: number) => void;
  onRoll: (expr: string, label: string) => void; onRemove: () => void; prepared: boolean; onPrepare: () => void;
  /** The campaign ruleset this spell is outside of, if it is. */
  outsideOf?: Ruleset;
}) {
  const [open, setOpen] = useState(false);
  const castLevels = [s.level, ...Array.from({ length: 9 - s.level }, (_, i) => s.level + 1 + i)].filter(l => l >= 1 && (slotsLeft[l - 1] ?? 0) > 0);
  const [lvl, setLvl] = useState(castLevels[0] ?? s.level);
  return (
    <Card as="li" surface="inset">
      <Row gap="sm">
        {s.level > 0 && <Chip as="button" tone={prepared ? 'gold' : 'plain'} aria-pressed={prepared} onClick={onPrepare}>{prepared ? 'prepared' : 'not prepared'}</Chip>}
        <SpellDisclosure open={open} onClick={() => setOpen(o => !o)}>
          <Text as="span" tone="parch">{s.name}</Text>
          <Text as="span" size="xs" tone="muted"> · {s.level === 0 ? 'cantrip' : `L${s.level}`} {s.school}{s.concentration ? ' · conc.' : ''}</Text>
        </SpellDisclosure>
        {outsideOf && <OutsideRulesetBadge ruleset={outsideOf} />}
        {s.damage && <Button size="sm" onClick={() => onRoll(s.damage!, `${s.name} (${s.damageType})`)} aria-label={`Roll ${s.name} damage`}>{s.damage}</Button>}
        {s.healing && <Button size="sm" onClick={() => onRoll(`${s.healing}${fmtMod(mod)}`, `${s.name} healing`)} aria-label={`Roll ${s.name} healing`}>{s.healing}{fmtMod(mod)}</Button>}
        {s.attack && <Button size="sm" onClick={() => onRoll(`1d20${fmtMod(mod)}`, `${s.name} spell attack`)} aria-label={`${s.name} spell attack`}>hit {fmtMod(mod)}</Button>}
        {s.save && <Chip tone="muted">DC {dc}</Chip>}
        <ConfirmButton variant="ghost" size="sm" label={`Forget ${s.name}`} idle={<X size="sm" />} armed="Forget?" onConfirm={onRemove} />
      </Row>
      {open && (
        <Box mt="sm" column gap="sm" enter>
          <Text size="xs" tone="muted">{s.castingTime} · {s.range} · {s.components} · {s.duration}</Text>
          <Text size="sm" tone="soft" leading="relaxed">{s.description}</Text>
          {s.level > 0 && (
            <Box className="pt-1">
              <Row gap="sm">
                <Dropdown width="36" value={lvl} onChange={setLvl} aria-label="Slot level to use"
                  options={castLevels.map(l => ({ value: l, label: `Level ${l} slot` }))} />
                <Button variant="primary" size="sm" disabled={!castLevels.length} onClick={() => onCast(lvl)}><Zap size="sm" /> Cast</Button>
                {!castLevels.length && <Text as="span" size="xs" tone="muted">No slots left to cast this spell.</Text>}
              </Row>
            </Box>
          )}
        </Box>
      )}
    </Card>
  );
}

/** A feature row: the name line opens its description; the usage marker sits beside it and stays visible. */
function FeatureItem({ feature: f, onUses }: { feature: FeatureEntry; onUses: (used: number) => void }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const tag = f.kind === 'race' ? f.source : f.kind === 'background' ? `${f.source} background` : `${f.source} ${f.level}`;
  const details = f.choices.filter(ch => ch.description);
  return (
    <FeatureRow>
      <FeatureHead>
        <FeatureDisclosure open={open} controls={panelId} onClick={() => setOpen(o => !o)}>
          <Text as="span" tone="parch">{f.name}</Text>
          <Chip tone="muted" numeric>{tag}</Chip>
          {f.choices.map(ch => <Chip key={ch.name} tone="gold" title={ch.description}>{ch.name}</Chip>)}
          {f.pending && <Chip tone="muted">not chosen</Chip>}
        </FeatureDisclosure>
        {f.uses && <UsesMarker name={f.name} uses={f.uses} onChange={onUses} />}
      </FeatureHead>
      <Box id={panelId} hidden={!open} mt="sm" column gap="sm" enter>
        <Text size="sm" tone="soft" leading="relaxed">{f.description || 'No description recorded.'}</Text>
        {details.map(ch => (
          <Text key={ch.name} size="xs" tone="muted" leading="relaxed"><Text as="span" tone="gold">{ch.name}</Text> · {ch.description}</Text>
        ))}
      </Box>
    </FeatureRow>
  );
}

/** Usage marker: checkboxes for a few uses, a counter for a pool (ki, sorcery points, Lay on Hands), or a
 *  counter of uses with the save DC they set (Relentless Rage). Max and recharge come from the derivation. */
function UsesMarker({ name, uses: u, onChange }: { name: string; uses: FeatureUses; onChange: (used: number) => void }) {
  if (u.unlimited) return <FeatureUsage label={`${name}: unlimited uses`} recharge=""><Chip tone="muted">Unlimited</Chip></FeatureUsage>;
  const recharge = u.recharge === 'short' ? 'Short rest' : 'Long rest';
  const label = `${name}: ${u.max - u.used} of ${u.max} left, recharges on a ${u.recharge} rest`;
  return (
    <FeatureUsage label={label} recharge={recharge}>
      {u.kind === 'pips' && <UsePips name={name} max={u.max} used={u.used} onChange={onChange} />}
      {u.kind === 'pool' && (
        <>
          <NumberStepper label={`${name} ${u.unit ?? 'points'} left`} value={u.max - u.used} min={0} max={u.max} onChange={n => onChange(u.max - n)} />
          <Text as="span" size="xs" tone="muted" numeric nowrap>/ {u.max}</Text>
        </>
      )}
      {u.kind === 'dc' && (
        <>
          <NumberStepper label={`${name} uses since a rest`} value={u.used} min={0} max={u.max} onChange={onChange} />
          <Chip tone="gold" numeric role="status" aria-label={`${name} save DC ${(u.dc?.base ?? 10) + (u.dc?.step ?? 5) * u.used}`}>DC {(u.dc?.base ?? 10) + (u.dc?.step ?? 5) * u.used}</Chip>
        </>
      )}
    </FeatureUsage>
  );
}

function AddItem({ onAdd, onCustom, refs }: { onAdd: (k: 'weapon' | 'armor' | 'gear', id: string) => void; onCustom: (n: string) => void; refs: import('../../../shared/types').RefData }) {
  const [pick, setPick] = useState('');
  const [custom, setCustom] = useState('');
  return (
    <FieldAndAction>
      <Dropdown value={pick} onChange={v => { setPick(v); if (v) { const [k, id] = v.split(':') as ['weapon' | 'armor' | 'gear', string]; onAdd(k, id); setPick(''); } }} aria-label="Add equipment" placeholder="Add equipment…"
        options={[
          ...refs.equipment.weapons.map(w => ({ value: `weapon:${w.id}`, label: `${w.name} (weapon)` })),
          ...refs.equipment.armor.map(a => ({ value: `armor:${a.id}`, label: `${a.name} (armor)` })),
          ...refs.equipment.gear.map(g => ({ value: `gear:${g.id}`, label: g.name })),
        ]} />
      <Row as="form" gap="xs" align="stretch" onSubmit={e => { e.preventDefault(); if (custom.trim()) { onCustom(custom.trim()); setCustom(''); } }}>
        <Input width="36" placeholder="Custom item" value={custom} onChange={e => setCustom(e.target.value)} aria-label="Custom item name" maxLength={60} />
        <Button size="sm" type="submit" aria-label="Add custom item"><Plus size="sm" /></Button>
      </Row>
    </FieldAndAction>
  );
}

/** Read-only XP: the GM awards it from the table. The bar fills with progress inside the current level. */
function XpBar({ xp, level }: { xp: number; level: number }) {
  const { current, next, pct } = xpProgress(xp, level);
  const fmt = (n: number) => n.toLocaleString();
  return (
    <Field label="XP" group>
      <Column gap="xs">
        <div role="progressbar" aria-label="Experience points" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}
          aria-valuetext={next === null ? `${fmt(current)} XP, highest level` : `${fmt(current)} of ${fmt(next)} XP for level ${level + 1}`}
          className="h-2 w-36 overflow-hidden rounded-full border border-line-soft bg-well">
          <div className="h-full bg-gold transition-[width]" style={{ width: `${pct}%` }} />
        </div>
        <Text size="xs" tone="muted" numeric aria-hidden>{next === null ? `${fmt(current)} XP · Max` : `${fmt(current)} / ${fmt(next)} XP`}</Text>
      </Column>
    </Field>
  );
}
