// The interactive character sheet. Every number is derived (shared/character.ts); every roll
// goes through the server; every edit autosaves over the socket. Non-owners get a read-only view.
// The level is changed only through Level up (components/LevelUp.tsx) or by removing the top level, so every
// level's choices are recorded in `levels` (shared/levelup.ts).
//
// Layout: a header card, then one body Grid (SHEET_COLUMNS) of five items in reading order: abilities, vitals
// (proficiency/speed/inspiration, hit points and the combat strip of initiative, armor class and conditions), the saves
// stack (saving throws, senses, proficiencies & training), skills, and the tabbed box. Breakpoints are container widths
// of the sheet's pane (`@container` on PageBody or the dock/pop-out wrapper), not the viewport:
// - below 576px (`@xl`): one column, every item stacked in that order.
// - 576px+: two columns. Abilities, vitals and the tabbed box span both; saves and skills sit side by side.
// - 1200px+: 280 | 280 | 616 (as fractions, so a track never overflows). Abilities span the first two columns; vitals
//   take the third column over two rows; saves and skills fill the first two columns below the abilities; the tabbed
//   box sits under the vitals in the third column.
// The combat strip is inside the vitals item, so it stays directly under the hit points at every width. Rows size to
// their content and every wrapping group breaks onto a new line instead of shrinking under its minimum, so cards never
// overlap. Section titles sit in CardFooter, not headers. Exceptions: the combat card labels its sub-sections at their
// top (they are compact blocks), the tabbed box's tab bar is its title, and the HP card's "Hit points" caption sits under
// its readout (a compact stat block).
import { useEffect, useId, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BedDouble, Coffee, Plus, Search, MapPin, MessageSquare, Trash2, X, Zap, ChevronLeft, AppWindow, ArrowUpCircle, Undo2 } from '../ui/icons';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import { rollModeFromEvent } from '../lib/rollMode';
import { bus } from '../lib/bus';
import { api } from '../lib/api';
import { itemListing } from '../../../shared/listing';
import { deriveCharacter, findSubclass, classSpells, classSummary, classLevels, normalizeInventory, characterSpellFilter, spellClassFilter, restFeatureUses } from '../../../shared/character';
import { bookAbbr } from '../../../shared/sources';
import { removeTopLevel, togglePrepared } from '../../../shared/levelup';
import { ABILITIES, ABILITY_NAMES, SKILLS, fmtMod, canLevelUp, xpProgress, type Ability } from '../../../shared/rules';
import { LevelUpDialog } from '../components/LevelUp';
import { itemFacts } from '../components/Listings';
import OutsideRulesetBadge from '../components/OutsideRulesetBadge';
import { useDeriveRefs, useOutsideRuleset, useRulesetRefs } from '../lib/ruleset';
import type { CharacterData, ClassDef, Derived, EquipmentRef, FeatureEntry, FeatureUses, InventoryItem, ItemListing, ListingType, MagicProps, RefData, Ruleset, SpellDef } from '../../../shared/types';
import { roll as rollDice } from '../../../shared/dice';

// Body tracks (see the layout note above). From 1200px the 280 | 280 | 616 split is kept as fractions with a 0 minimum.
const SHEET_COLUMNS = { xs: 1, '@xl': 2, '@1200': 'minmax(0, 280fr) minmax(0, 280fr) minmax(0, 616fr)' };
// From 1200px: abilities | vitals (first half) | the rest. The last row is flexible, so the tall saves and skills
// items (which span rows 2 and 3) grow it rather than row 2, and the tabbed box starts right under the vitals.
const SHEET_ROWS = { '@1200': 'auto auto 1fr' };
// Proficiency/speed/inspiration beside the hit points: two tracks of at least 300px (the 616px column fits both), one
// below that. `min(…, 100%)` keeps a track inside a narrower pane.
const VITALS_COLUMNS = 'repeat(auto-fit, minmax(min(100%, 18.75rem), 1fr))';
// The three tiles: at least 92px each (the Proficiency caption's width), so they wrap to two a line before they squeeze.
const TILE_COLUMNS = 'repeat(auto-fit, minmax(min(100%, 5.75rem), 1fr))';
import { Avatar, Box, Button, Card, Chip, Column, ConfirmButton, Disclosure, DisclosureCard, EmptyState, Field, Grid, GridItem, Input, LinkButton, List, ListItem, NumberStepper, Dropdown, ProgressBar, Row, Segmented, StatTile, Tab, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow, Textarea, CardDivider, CardFooter, AttackHeader, ConditionList, ConditionPicker, DeathSaves, HitPointsCard, InspirationMark, InventoryRow, PickerOption, ProfileGroup, RollChip, ScoreBadge, SenseList, SenseRow, SheetPanel, SheetSection, SheetTabBar, SkillHeader, SkillRow, SlotLevel, SavePill, SavesGrid, SpellFilter, TileLabel, CombatCard, SheetCard, SheetNameInput, FeatureRow, FeatureHead, FeatureUsage, UsePips, Page, PageBody, P, Caption, Label, H2, keepSelection } from '../ui';
import { characterDrop, uid } from '../lib/rules-ui';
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
  const panelId = useId();
  const [spellFilter, setSpellFilter] = useState<'all' | 'prepared'>('all');
  const [spellLevel, setSpellLevel] = useState<number | null>(null);
  const [levelUpOpen, setLevelUpOpen] = useState(false);
  const dirty = useRef(false);
  const timer = useRef<number | undefined>(undefined);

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
  /** Posts an entry of this sheet to the log. The server reads the stored sheet, so an edit still waiting goes out first. */
  const post = async (type: ListingType, entryId: string, name: string) => {
    if (dirty.current && draft) {
      window.clearTimeout(timer.current);
      live.saveCharacter(id, draft);
      dirty.current = false;
    }
    try {
      await live.postListing(id, type, entryId);
      showToast(`${name} posted to chat.`);
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  if (!refs || !offers) {
    const loading = <Box pad="2xl"><P tone="muted">Loading rules…</P></Box>;
    return variant === 'page'
      ? <Page><PageBody>{loading}</PageBody></Page>
      : loading;
  }
  if (!rec || !draft) {
    const notFound = (
      <Box pad="2xl">
        <EmptyState icon={<Search size="lg" />} title="Character not found">It may have been deleted.</EmptyState>
        <Box className="mt-4 text-center">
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
  // Picks outside the campaign ruleset, named in the header (spells are marked in their own rows).
  const outsidePicks = ruleset ? [
    ...[refs.races.find(r => r.id === draft.race), cls, subclass, background,
      ...classLevels(draft, refs).slice(1).flatMap(p => [p.cls, findSubclass(p.cls, p.subclass)])]
      .filter(x => x && outside(x.id)).map(x => x!.name),
    ...[...new Set(draft.levels.flatMap(l => [l.feat, ...Object.values(l.featPicks ?? {})]))].filter(id => outside(id))
      .map(id => refs.feats.find(f => f.id === id)?.name ?? id!),
  ] : [];
  const roll = (expression: string, label: string, mm: Mode = mode) => live.roll({ expression, label, mode: mm });
  // d20 rolls: Ctrl/Cmd+click forces disadvantage, Shift+click advantage (rollModeFromEvent); damage keeps `roll`.
  const rollD20 = (expression: string, label: string, e?: ReactMouseEvent) => roll(expression, label, rollModeFromEvent(e, mode));
  const check = (ab: Ability, e?: ReactMouseEvent) => rollD20(`1d20${fmtMod(d.checks[ab])}`, `${ABILITY_NAMES[ab]} check`, e);
  const save = (ab: Ability, e?: ReactMouseEvent) => rollD20(`1d20${fmtMod(d.saves[ab].value)}`, `${ABILITY_NAMES[ab]} save`, e);
  const skill = (sid: string, e?: ReactMouseEvent) => {
    const s = SKILLS.find(x => x.id === sid)!;
    rollD20(`1d20${fmtMod(d.skills[sid].value)}`, `${s.name} (${s.ability.toUpperCase()})`, e);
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
      slotsUsed: Array(9).fill(0), pactSlotsUsed: Array(9).fill(0), exhaustion: Math.max(0, draft.exhaustion - 1),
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
      // Multiclassed: spent dice come off the largest first (Derived.hitDice.dice).
      const r = rollDice(`1d${d.hitDice.dice[used] ?? d.hitDice.die}${fmtMod(d.mods.con)}`);
      healed += Math.max(1, r.total);
      used += 1;
    }
    // Pact magic and Visceral Surge come back on a short rest (kept apart when multiclassed); other slots do not.
    const slotsUsed = d.spellcasting?.shortRest ? Array(9).fill(0) : draft.slotsUsed;
    patch({ hpCurrent: Math.min(d.maxHp, draft.hpCurrent + healed), hitDiceUsed: used, slotsUsed, pactSlotsUsed: Array(9).fill(0), featureUses: restFeatureUses(draft, refs, 'short') });
    showToast(spend ? `Short rest: healed ${healed}.` : 'Short rest: no hit dice left to spend.');
  };

  // ---- inventory ----------------------------------------------------------------------
  // Saves from when magic items were a list of their own are read as weapons, armor and gear (normalizeInventory).
  const inv = normalizeInventory(draft.inventory, refs);
  const setInv = (next: typeof inv) => patch({ inventory: next });
  const addFromCatalogue = (kind: 'weapon' | 'armor' | 'gear', refId: string) => {
    const def = (kind === 'weapon' ? refs.equipment.weapons : kind === 'armor' ? refs.equipment.armor : refs.equipment.gear).find(x => x.id === refId);
    if (def) setInv([...inv, { uid: uid(), name: def.name, kind, ref: def.id, qty: 1, weight: def.weight, equipped: false }]);
  };
  // A generic magic weapon or armor ("any sword") plays by the base the character picks; its weight is the base's.
  const setBase = (i: number, baseId: string) => {
    const it = inv[i];
    const base = (it.kind === 'weapon' ? refs.equipment.weapons : refs.equipment.armor).find(x => x.id === baseId);
    setInv(inv.map((x, j) => j === i ? { ...x, base: baseId, weight: base?.weight ?? x.weight } : x));
  };

  // ---- spells -------------------------------------------------------------------------
  // Always-prepared spells (FeatureDef.alwaysPrepared) are listed and prepared without being picked;
  // a feature the character has grants them, so they never get the outside-ruleset badge.
  const alwaysPrepared = new Set(d.spellcasting?.alwaysPrepared ?? []);
  const isPrepared = (id: string) => alwaysPrepared.has(id) || draft.spellsPrepared.includes(id);
  const knownSpells = [...new Set([...draft.spellsKnown, ...alwaysPrepared])].map(id => refs.spells.find(s => s.id === id)).filter((s): s is SpellDef => !!s);
  const spellLevels = [...new Set(knownSpells.map(s => s.level))].sort((a, b) => a - b);
  // The chosen level's chip goes with its last spell, so the choice goes too: otherwise the list stays empty with nothing to clear.
  if (spellLevel !== null && !spellLevels.includes(spellLevel)) setSpellLevel(null);
  const masteryName = (m: string) => refs.options.find(g => g.id === 'weapon-mastery')?.options.find(o => o.id === m)?.name ?? m;
  const slots = d.spellcasting?.slots ?? [];
  const pact = d.spellcasting?.pact;
  const pactUsed = draft.pactSlotsUsed ?? Array(9).fill(0);
  // Slots a spell can be cast with: shared slots plus a multiclass character's separate pact slots.
  const slotsLeft = (d.spellcasting?.slotsLeft ?? []).map((n, i) => n + (pact?.slotsLeft[i] ?? 0));
  const castSpell = (s: SpellDef, level: number) => {
    if (s.level === 0) return;
    const idx = level - 1;
    if ((draft.slotsUsed[idx] ?? 0) < (slots[idx] ?? 0)) {
      const used = [...draft.slotsUsed]; used[idx] = (used[idx] ?? 0) + 1;
      return patch({ slotsUsed: used });
    }
    if (pact && (pactUsed[idx] ?? 0) < (pact.slots[idx] ?? 0)) {
      const used = [...pactUsed]; used[idx] = (used[idx] ?? 0) + 1;
      return patch({ pactSlotsUsed: used });
    }
    showToast(`No level ${level} slots left.`, 'error');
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
              {d.spellcasting && (d.spellcasting.classes.length > 1
                ? <Caption as="span" numeric>{d.spellcasting.classes.map(k => `${k.name}: spell attack ${fmtMod(k.attack)} · DC ${k.saveDc}`).join(' / ')}</Caption>
                : <Caption as="span" numeric>Spell attack {fmtMod(d.spellcasting.attack)} · DC {d.spellcasting.saveDc}</Caption>)}
            </AttackHeader>
            {d.attacks.length === 0 ? (
              <P tone="muted">Equip a weapon to attack with it.</P>
            ) : (
              <Box className="overflow-x-auto">
                <Card>
                  <Table>
                    <TableHead>
                      <TableHeaderCell>Attack</TableHeaderCell>
                      <TableHeaderCell className="w-20">Range</TableHeaderCell>
                      <TableHeaderCell className="w-16" center>Hit</TableHeaderCell>
                      <TableHeaderCell className="w-28">Damage</TableHeaderCell>
                      <TableHeaderCell className="w-32">Notes</TableHeaderCell>
                    </TableHead>
                    <TableBody>
                      {d.attacks.map(a => (
                        <TableRow key={a.id}>
                          <TableCell>{a.name}</TableCell>
                          <TableCell><Caption as="span" numeric>{a.range}</Caption></TableCell>
                          <TableCell center>
                            <RollChip kind="attack" onClick={e => rollD20(`1d20${fmtMod(a.bonus)}`, `${a.name} attack`, e)}>{fmtMod(a.bonus)}</RollChip>
                          </TableCell>
                          <TableCell>
                            <RollChip kind="damage" onClick={() => roll(a.damage, `${a.name} damage (${a.damageType})`)}>
                              {a.damage} <Caption as="span">{a.damageType}</Caption>
                            </RollChip>
                          </TableCell>
                          <TableCell>
                            <Caption as="span">{[a.finesse ? 'Finesse' : '', a.mastery ? `Mastery: ${masteryName(a.mastery)}` : ''].filter(Boolean).join(' · ')}</Caption>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Card>
              </Box>
            )}
          </Box>
        );

      case 'spells':
        if (!d.spellcasting) return <P tone="muted">This character has no spellcasting.</P>;
        const spellClass = spellClassFilter(draft, refs);
        const shownSpells = knownSpells
          .filter(s => (spellFilter === 'all' || isPrepared(s.id)) && (spellLevel === null || s.level === spellLevel))
          .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
        return (
          <Box column gap="md">
            <Row wrap gap="xs">
              {d.spellcasting.classes.length > 1 ? d.spellcasting.classes.map(k => (
                <Chip key={k.id} tone="gold">{k.name}: Attack {fmtMod(k.attack)} · DC {k.saveDc} · {k.ability.toUpperCase()}</Chip>
              )) : (
                <>
                  <Chip tone="gold">Attack {fmtMod(d.spellcasting.attack)}</Chip>
                  <Chip tone="gold">DC {d.spellcasting.saveDc}</Chip>
                  <Chip>{d.spellcasting.ability.toUpperCase()}</Chip>
                </>
              )}
            </Row>
            <EditControls canEdit={canEdit}>
              <Row wrap gap="xs" align="stretch">
                {slots.map((max, i) => max > 0 && (
                  <SlotLevel key={i} level={i + 1} max={max} used={draft.slotsUsed[i] ?? 0} left={d.spellcasting!.slotsLeft[i]}
                    onToggle={(k, wasUsed) => { const u = [...draft.slotsUsed]; u[i] = wasUsed ? k : k + 1; patch({ slotsUsed: u }); }} />
                ))}
              </Row>
              {pact && (
                <Column gap="xs" role="group" aria-label="Pact magic">
                  <Label>Pact magic · recovers on a short rest</Label>
                  <Row wrap gap="xs" align="stretch">
                    {pact.slots.map((max, i) => max > 0 && (
                      <SlotLevel key={i} level={i + 1} max={max} used={pactUsed[i] ?? 0} left={pact.slotsLeft[i]}
                        onToggle={(k, wasUsed) => { const u = [...pactUsed]; u[i] = wasUsed ? k : k + 1; patch({ pactSlotsUsed: u }); }} />
                    ))}
                  </Row>
                </Column>
              )}
            </EditControls>
            {/* Only levels with a spell are offered, so a level alone never empties the list. */}
            {spellFilter === 'prepared' && shownSpells.length === 0 && (
              <P tone="muted">No prepared {spellLevel === null ? 'spells' : spellLevel === 0 ? 'cantrips' : `level ${spellLevel} spells`}.</P>
            )}
            {[...new Set(shownSpells.map(s => s.level))].map(level => (
              <Column key={level} gap="xs">
                <Label as="h3">{level === 0 ? 'Cantrips' : `Level ${level}`}</Label>
                <List gap="xs">
                  {shownSpells.filter(s => s.level === level).map(s => {
                    // Roll with the class whose list has the spell; the first spellcasting class otherwise.
                    const castsWith = d.spellcasting!.classes.find(k => k.id === spellClass(s)) ?? d.spellcasting!.classes[0] ?? d.spellcasting!;
                    return (
                    <SpellRow key={s.id} canEdit={canEdit} spell={s} mod={castsWith.attack} dc={castsWith.saveDc} slotsLeft={slotsLeft}
                      onCast={(lvl) => castSpell(s, lvl)} onRoll={(expr, label) => roll(expr, label)} onRollD20={rollD20}
                      onRemove={() => patch({ spellsKnown: draft.spellsKnown.filter(x => x !== s.id), spellsPrepared: draft.spellsPrepared.filter(x => x !== s.id) })}
                      prepared={isPrepared(s.id)} outsideOf={outside(s.id) && !alwaysPrepared.has(s.id) ? ruleset : undefined}
                      onPrepare={() => patch({ spellsPrepared: togglePrepared(draft, refs, s.id) })} onPost={() => post('spell', s.id, s.name)} />
                    );
                  })}
                </List>
              </Column>
            ))}
            <EditControls canEdit={canEdit}>
              <SpellPicker known={draft.spellsKnown} cls={cls} character={draft} refs={refs} allSpells={offers.spells} ruleset={ruleset} onChange={ids => patch({ spellsKnown: ids, spellsPrepared: ids })} />
            </EditControls>
          </Box>
        );

      case 'inventory':
        return (
          <Box column gap="sm">
            <Row wrap gap="sm">
              <Label as="span">Carried</Label>
              <Chip tone={d.encumbrance !== 'none' ? 'enemy' : 'plain'}>{d.weight} / {d.carryCapacity} lb{d.encumbrance !== 'none' ? ` · ${d.encumbrance}` : ''}</Chip>
            </Row>
            <EditControls canEdit={canEdit}>
              <Box measure="md">
                {/* Each field stays wide enough for four digits: five share a line where they fit (the 448px box), else they wrap. */}
                <Grid columns="repeat(auto-fit, minmax(5.375rem, 1fr))" gap="xs">
                  {(['cp', 'sp', 'ep', 'gp', 'pp'] as const).map(k => (
                    <Card as="label" key={k} column gap="xs" className="text-center">
                      <Label as="span">{k}</Label>
                      <Input type="number" min={0} numeric center value={draft.currency[k]} onChange={e => patch({ currency: { ...draft.currency, [k]: Math.max(0, Number(e.target.value) || 0) } })} />
                    </Card>
                  ))}
                </Grid>
              </Box>
            </EditControls>
            <List gap="xs">
              {inv.length === 0 && <ListItem><P tone="muted">Nothing carried yet.{canEdit && ' Add equipment below.'}</P></ListItem>}
              {inv.map((it, i) => (
                <InventoryItemRow key={it.uid} canEdit={canEdit} item={it} listing={itemListing(it, refs)} showMastery={ruleset === '2024'} offers={offers.equipment}
                  onChange={p => setInv(inv.map((x, j) => j === i ? { ...x, ...p } : x))} onBase={v => setBase(i, v)}
                  onDrop={() => setInv(inv.filter((_, j) => j !== i))} onPost={() => post('item', it.uid, it.name)} />
              ))}
            </List>
            <EditControls canEdit={canEdit}>
              <AddItem onAdd={addFromCatalogue} onCustom={(name) => setInv([...inv, { uid: uid(), name, kind: 'custom', qty: 1, weight: 0, equipped: false }])} refs={offers} />
            </EditControls>
          </Box>
        );

      case 'features':
        // Class, subclass, feat, racial and background features (shared/character.ts), each a collapsible row.
        return (
          <List gap="xs">
            {d.features.map(f => <FeatureItem key={f.id} canEdit={canEdit} feature={f} onUses={n => setFeatureUses(f.id, n)} onPost={() => post('feature', f.id, f.name)} />)}
            {!d.features.length && <ListItem><P tone="muted">Nothing recorded.</P></ListItem>}
          </List>
        );

      case 'background':
        return (
          <Box column gap="md">
            <P tone="muted">{background ? <><P as="span" tone="parch">{background.name}</P> · {background.feature}</> : 'No background chosen.'}</P>
            <Grid columns={{ xs: 1, sm: 2 }} gap="sm">
              {(['traits', 'ideals', 'bonds', 'flaws'] as const).map(k => (
                <Field key={k} label={k}>
                  <Textarea value={draft.personality[k]} onChange={e => patch({ personality: { ...draft.personality, [k]: e.target.value } })} maxLength={600} />
                </Field>
              ))}
            </Grid>
          </Box>
        );

      case 'notes':
        return (
          <Field label="Notes">
            <Textarea className="min-h-40 flex-1" value={draft.notes} onChange={e => patch({ notes: e.target.value })} maxLength={4000} />
          </Field>
        );
    }
  };

  const abilityTile = (a: Ability) => (
    <StatTile key={a} onClick={e => check(a, e)}
      top={<Label>{a.toUpperCase()}</Label>}
      value={<><H2>{fmtMod(d.mods[a])}</H2><ScoreBadge value={d.scores[a]} /></>} />
  );

  const sheetContent = (
    <>
      {levelUpOpen && canEdit && (
        <LevelUpDialog character={draft} refs={refs} onClose={() => setLevelUpOpen(false)}
          onConfirm={next => { commit(next); setLevelUpOpen(false); showToast(`${next.name || 'The hero'} reached level ${next.level}.`); }} />
      )}
      <Box column gap="md" minWidth0>

        {/* ---------- Header: portrait, name, level, XP; roll mode, hit dice, rests, map. ---------- */}
        <EditControls canEdit={canEdit}>
          <Card>
            <Row wrap>
              <Row grow>
                <Portrait url={draft.portrait} disabled={!canEdit} onChange={url => patch({ portrait: url })} />
                <Column grow>
                  <SheetNameInput value={draft.name} onChange={e => patch({ name: e.target.value })} maxLength={60} />
                  <Caption className="capitalize">{draft.race} · {classSummary(draft, refs)}{background ? ` · ${background.name}` : ''}{draft.alignment?.trim() ? ` · ${draft.alignment}` : ''}</Caption>
                  {ruleset && outsidePicks.length > 0 && (
                    <Row wrap gap="xs">{outsidePicks.map(n => <OutsideRulesetBadge key={n} ruleset={ruleset} name={n} />)}</Row>
                  )}
                  <Row wrap>
                    <ProgressBar {...xpBarProps(draft.xp, draft.level)} />
                    {/* Players see it only with the XP for the next level (the server enforces the same rule); the GM can
                        always level, and sees it gold once the XP is there. */}
                    {(gm || (canEdit && canLevelUp(draft.level, draft.xp))) && (
                      <Button size="sm"
                        variant={canLevelUp(draft.level, draft.xp) ? 'primary' : 'default'}
                        onClick={() => draft.level >= 20 ? showToast('Level 20 is the highest level.', 'error') : setLevelUpOpen(true)}>
                        <ArrowUpCircle size="sm" /> Level up
                      </Button>
                    )}
                    {draft.level > 1 && (
                      <ConfirmButton variant="ghost" label={`Remove level ${draft.level}`} idle={<Undo2 size="sm" />} armed={`Remove level ${draft.level}?`}
                        onConfirm={() => { commit(removeTopLevel(draft, refs)); showToast(`Removed level ${draft.level}.`); }} />
                    )}
                  </Row>
                </Column>
              </Row>
              {/* Table controls: a label track and a control track, so each row's control starts on one edge.
                  Actions stay enabled and explain a refusal in a toast, so nothing is disabled without a reason. */}
              <Grid columns="auto auto" gap="md" rowGap="sm" align="center">
                <Label as="span">Rolls</Label>
                <Segmented size="sm" label="Roll mode for d20 rolls" value={mode} onChange={setMode} options={[
                  { value: 'normal', label: 'Normal' },
                  { value: 'advantage', label: 'Adv' },
                  { value: 'disadvantage', label: 'Dis' },
                ]} />
                <Label as="span">Hit dice</Label>
                <Row>
                  <Chip title="Hit dice remaining">{d.hitDice.remaining} / {d.hitDice.total} {hitDiceLabel(d.hitDice.dice)}</Chip>
                </Row>
                <Label as="span">Rest</Label>
                <Row wrap gap="xs">
                  {/* With no hit dice left the rest still recovers short-rest features (and pact slots); it just heals nothing. */}
                  <Button size="sm" onClick={() => shortRest(d.hitDice.remaining < 1 ? 0 : 1)}><Coffee size="sm" /> Short rest</Button>
                  <Button size="sm" onClick={longRest}><BedDouble size="sm" /> Long rest</Button>
                </Row>
                {/* Only the GM places tokens (the server refuses a player's). */}
                {gm && (
                  <>
                    <Label as="span">Map</Label>
                    <Row>
                      <Button size="sm" onClick={dropTheTable}><MapPin size="sm" /> Place on map</Button>
                    </Row>
                  </>
                )}
              </Grid>
            </Row>
          </Card>
        </EditControls>

        {/* ---------- Body: one grid (see the layout note at the top of the file). Five items in reading order:
            abilities, vitals (proficiency/speed/inspiration, hit points, combat strip), saves stack, skills, tabbed box.
            The combat strip lives inside the vitals item, so it sits directly under the hit points at every width. ---------- */}
        <Grid gap="md" columns={SHEET_COLUMNS} rows={SHEET_ROWS}>
          <EditControls canEdit={canEdit}>
            {/* Abilities: three tiles a row, six from 448px of the sheet's container. */}
            <GridItem colSpan={{ '@xl': 2 }}>
              <Grid columns={{ xs: 3, '@md': 6 }} gap="md">
                {ABILITIES.map(abilityTile)}
              </Grid>
            </GridItem>

            {/* Vitals. The tile group and the hit points share a line when both get 300px and the hit points wrap below the
                tiles otherwise; the combat strip always follows the hit points. */}
            <GridItem colSpan={{ '@xl': 2, '@1200': 1 }} rowSpan={{ '@1200': 2 }} column gap="md">
              <Grid columns={VITALS_COLUMNS} gap="md">
                <Grid columns={TILE_COLUMNS} gap="md">
                  <StatTile
                    top={<Label>Proficiency</Label>}
                    value={<H2>{fmtMod(d.prof)}</H2>}
                    bottom={<Caption>Bonus</Caption>} />
                  <StatTile
                    top={<Label>Walking</Label>}
                    value={<H2>{d.speed}<Caption as="span"> ft.</Caption></H2>}
                    bottom={<Caption>Speed</Caption>} />
                  <StatTile selected={draft.inspiration} onClick={() => patch({ inspiration: !draft.inspiration })}
                    top={<InspirationMark on={draft.inspiration} />}
                    bottom={<Caption>Heroic<br />Inspiration</Caption>} />
                </Grid>
                <HitPoints current={draft.hpCurrent} max={d.maxHp} temp={draft.hpTemp} onChange={patch} />
              </Grid>
              {/* Combat row: the same two tracks as the row above, so the initiative and armor tiles size and wrap like the
                  proficiency tiles and the combat card takes the hit points' track. */}
              <Grid columns={VITALS_COLUMNS} gap="md">
                <Grid columns={TILE_COLUMNS} gap="md">
                  <StatTile onClick={e => rollD20(`1d20${fmtMod(d.initiative)}`, 'Initiative', e)}
                    top={<Label>Initiative</Label>}
                    value={<H2>{fmtMod(d.initiative)}</H2>}
                    bottom={<Caption>Bonus</Caption>} />
                  {/* The source is cut short; the full text shows on hover. */}
                  <StatTile
                    top={<Label>Armor</Label>}
                    value={<H2>{d.ac}</H2>}
                    bottom={<Caption className="max-w-full truncate" title={d.acSource}>{d.acSource || 'Class'}</Caption>} />
                </Grid>
                <CombatCard>
                  <SheetSection>
                    <TileLabel>Exhaustion &amp; death</TileLabel>
                    <Row wrap justify="space-between" gap="sm">
                      <Caption as="span">Exhaustion</Caption>
                      <NumberStepper label="Exhaustion level" value={draft.exhaustion} min={0} max={6} onChange={n => patch({ exhaustion: n })} />
                    </Row>
                    {draft.hpCurrent === 0 && (
                      <DeathSaves successes={draft.deathSaves.successes} failures={draft.deathSaves.failures}
                        onChange={(kind, value) => patch({ deathSaves: { ...draft.deathSaves, [kind]: value } })}
                        onRoll={e => rollD20('1d20', 'Death save', e)} />
                    )}
                  </SheetSection>
                  <CardDivider vertical />
                  <SheetSection>
                    <Row justify="space-between">
                      <TileLabel>Conditions</TileLabel>
                      <ConditionPicker label="Edit">
                        {offers.conditions.map(c => {
                          const on = draft.conditions.includes(c.id);
                          return <Chip key={c.id} selected={on} aria-pressed={on} title={c.description} onClick={() => patch({ conditions: on ? draft.conditions.filter(x => x !== c.id) : [...draft.conditions, c.id] })}>{c.name}</Chip>;
                        })}
                      </ConditionPicker>
                    </Row>
                    <ConditionList>
                      {activeConditions.length === 0 && <Caption as="span">None</Caption>}
                      {activeConditions.map(c => <Chip key={c.id} tone="gold" title={c.description}>{c.name}</Chip>)}
                    </ConditionList>
                  </SheetSection>
                </CombatCard>
              </Grid>
            </GridItem>

            {/* Saving throws, senses, proficiencies & training. The last card takes the rest of the cell's height. */}
            <GridItem rowSpan={{ '@1200': 2 }} column gap="md">
              <SheetCard>
                <SavesGrid>
                  {ABILITIES.map(a => (
                    <SavePill key={a} ability={a} value={fmtMod(d.saves[a].value)} proficient={d.saves[a].proficient} onClick={e => save(a, e)} />
                  ))}
                </SavesGrid>
                <CardFooter>Saving throws</CardFooter>
              </SheetCard>

              <SheetCard>
                <SenseList>
                  {([['Perception', d.passivePerception], ['Investigation', passive('investigation')], ['Insight', passive('insight')]] as const).map(([name, value]) => (
                    <SenseRow key={name} name={name} value={String(value)} />
                  ))}
                </SenseList>
                <CardFooter>Senses</CardFooter>
              </SheetCard>

              <SheetCard grow>
                <Box grow scroll="y" column gap="sm">
                  <ProfileGroup label="Armor" items={d.armorProfs} />
                  <ProfileGroup label="Weapons" items={d.weaponProfs} />
                  <ProfileGroup label="Tools" items={draft.toolProfs} />
                  <ProfileGroup label="Languages" items={draft.languages} />
                </Box>
                <CardFooter>Proficiencies & training</CardFooter>
              </SheetCard>
            </GridItem>

            {/* Skills */}
            <GridItem rowSpan={{ '@1200': 2 }} column>
              <SheetCard grow>
                <SkillHeader />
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
                      onRoll={e => skill(s.id, e)} />
                  );
                })}
                {canEdit && <Caption className="text-center mt-2">Click a dot to toggle proficiency.</Caption>}
                <CardFooter>Skills</CardFooter>
              </SheetCard>
            </GridItem>
          </EditControls>

          {/* Tabbed primary box: fixed tab bar and chip row, one scroll region. The spells, inventory and features tabs set their
              own EditControls, around everything but the parts that open a row. */}
          <GridItem colSpan={{ '@xl': 2, '@1200': 1 }} column>
            <SheetCard grow tall>
              <SheetTabBar>
                {SHEET_TABS.map(t => (
                  <Tab key={t.id} panelId={panelId} selected={tab === t.id} onSelect={() => setTab(t.id)}>{t.label}</Tab>
                ))}
              </SheetTabBar>
              {tab === 'spells' && d.spellcasting && (
                <SpellFilter>
                  {(['all', 'prepared'] as const).map(f => (
                    <Chip key={f} selected={spellFilter === f} aria-pressed={spellFilter === f} onClick={() => setSpellFilter(f)}>{f === 'all' ? 'All' : 'Prepared'}</Chip>
                  ))}
                  {spellLevels.map(l => (
                    <Chip key={l} selected={spellLevel === l} aria-pressed={spellLevel === l} aria-label={l === 0 ? 'Cantrip spells' : `Level ${l} spells`}
                      onClick={() => setSpellLevel(spellLevel === l ? null : l)}>{l === 0 ? 'Cantrip' : `L${l}`}</Chip>
                  ))}
                </SpellFilter>
              )}
              <SheetPanel id={panelId} label={SHEET_TABS.find(t => t.id === tab)!.label}>
                {tab === 'spells' || tab === 'inventory' || tab === 'features' ? tabBody() : <EditControls canEdit={canEdit}>{tabBody()}</EditControls>}
              </SheetPanel>
            </SheetCard>
          </GridItem>
        </Grid>
      </Box>
    </>
  );

  if (variant === 'page') {
    return (
      <Page>
        <PageBody>
          <Column gap="lg">
            <Row wrap justify="space-between">
              <Row wrap>
                <LinkButton size="sm" to={`/c/${cid}/characters`}><ChevronLeft size="sm" /> Roster</LinkButton>
                {!canEdit && (
                  <P tone="muted">Read-only: only the owner or the GM can edit this sheet.</P>
                )}
              </Row>
              <Button size="sm" onClick={() => popOutSheet(cid, id)}><AppWindow size="sm" /> Pop out</Button>
            </Row>
            {sheetContent}
          </Column>
        </PageBody>
      </Page>
    );
  }

  return <Box minWidth0 className="@container">{sheetContent}</Box>;
}

// ------------------------------------------------------------------------------------

/** Controls that change the character or roll for it, disabled for a viewer who may not edit (the server refuses the changes
 *  too). What only reads stays outside: the tabs, the spell filter and the parts that open a row. The fieldset has no box or role of
 *  its own, so it goes around any part of a layout. */
function EditControls({ canEdit, children }: { canEdit: boolean; children: ReactNode }) {
  return <Box as="fieldset" role="presentation" disabled={!canEdit} className="contents">{children}</Box>;
}

/** Portrait upload, shown as the character's map token. The page owns the upload and its busy state; the frame and caption come from the library. */
function Portrait({ url, onChange, disabled }: { url: string | null; onChange: (u: string | null) => void; disabled: boolean }) {
  const [busy, setBusy] = useState(false);
  const showToast = useStore(s => s.showToast);
  return (
    <Avatar shape="token" src={url} alt="Portrait" label={busy ? 'Uploading…' : 'Portrait'} busy={busy} disabled={disabled}
      onFile={async file => {
        setBusy(true);
        try { const { url: u } = await api.upload(file); onChange(u); } catch (err) { showToast((err as Error).message, 'error'); } finally { setBusy(false); }
      }} />
  );
}

/** Hit points. The page clamps and saves; the card shows the readout and the controls. */
function HitPoints({ current, max, temp, onChange }: { current: number; max: number; temp: number; onChange: (p: Partial<CharacterData>) => void }) {
  const [amount, setAmount] = useState(1);
  const heal = () => onChange({ hpCurrent: Math.max(current, Math.min(max, current + amount)) });
  // Damage lowers current hit points only; temporary hit points are edited in their own field.
  const hurt = () => onChange({ hpCurrent: Math.max(0, current - amount) });
  return (
    <HitPointsCard current={current} max={max} temp={temp} amount={amount}
      onAmount={n => setAmount(Math.max(0, n))} onHeal={heal} onHurt={hurt}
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
    <Card column gap="sm">
      <Row gap="sm" align="stretch">
        <Input grow placeholder="Search class spells" value={q} onChange={e => setQ(e.target.value)} />
        <Dropdown<'all' | number> label="Spell level" width="md" value={level} onChange={setLevel}
          options={[{ value: 'all', label: 'All levels' }, ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(l => ({ value: l, label: l === 0 ? 'Cantrip' : `Level ${l}` }))]} />
        <Button variant="ghost" size="sm" aria-label="Close" onClick={() => setOpen(false)}><X size="sm" /></Button>
      </Row>
      <Box scroll="both" className="max-h-56">
        <Grid as="ul" columns={{ xs: 1, sm: 2 }} gap="xs">
          {list.map(s => {
            const on = known.includes(s.id);
            return (
              <ListItem key={s.id}>
                <PickerOption selected={on} onClick={() => onChange(on ? known.filter(x => x !== s.id) : [...known, s.id])}>
                  {s.name} <Caption as="span">{s.level === 0 ? '· cantrip' : `· L${s.level}`}{s.book ? ` · ${bookAbbr(s.book)}` : ''}</Caption>
                </PickerOption>
              </ListItem>
            );
          })}
        </Grid>
      </Box>
    </Card>
  );
}

/** Posts the open row's entry to the log. It changes nothing on the sheet, so it stays outside EditControls. */
function PostButton({ name, onPost }: { name: string; onPost: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button size="sm" aria-label={`Post to chat: ${name}`} disabled={busy} onClick={() => { setBusy(true); void onPost().finally(() => setBusy(false)); }}>
      <MessageSquare size="sm" /> Post to chat
    </Button>
  );
}

/** A carried item: a click on the row opens its facts and description; the controls stay visible. */
function InventoryItemRow({ canEdit, item: it, listing, showMastery, offers, onChange, onBase, onDrop, onPost }: {
  canEdit: boolean; item: InventoryItem; listing: ItemListing; showMastery: boolean;
  /** What a generic weapon or armor may take as its base. */
  offers: EquipmentRef;
  onChange: (p: Partial<InventoryItem>) => void; onBase: (id: string) => void; onDrop: () => void; onPost: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen(o => !o);
  const { def } = listing;
  const wearable = it.kind === 'weapon' || it.kind === 'armor';
  const line = def.rarity ? [def.itemType, def.rarity, def.attunement ? `attunement${def.attunementReq ? ` ${def.attunementReq}` : ''}` : ''].filter(Boolean).join(' · ') : it.notes;
  const facts = itemFacts(listing, showMastery);
  return (
    <InventoryRow onToggle={toggle}>
      {/* The basis keeps 8rem for the name, beside the equipped chip (6rem with its gap) when there is one: with less than
          this left, the controls after it break onto the next line. */}
      <Row grow gap="sm" className={wearable ? 'basis-56' : 'basis-32'}>
        {/* As wide as its text, so the chip follows the name. */}
        <Row className="min-w-0">
          <Disclosure open={open} onClick={toggle}>
            <Column as="span" grow gap="none">
              <P as="span" tone="parch" className="wrap-anywhere">{it.name}</P>
              {line && <Caption as="span" className="wrap-anywhere">{line}</Caption>}
            </Column>
          </Disclosure>
        </Row>
        {wearable && (
          <EditControls canEdit={canEdit}>
            <Chip selected={it.equipped} aria-label={`${it.name} equipped`} aria-pressed={it.equipped} onClick={() => onChange({ equipped: !it.equipped })}>{it.equipped ? 'equipped' : 'stowed'}</Chip>
          </EditControls>
        )}
      </Row>
      <EditControls canEdit={canEdit}>
        {(listing.kind === 'weapon' || listing.kind === 'armor') && listing.def.generic && (
          <Dropdown label={`Base of ${it.name}`} value={it.base} onChange={onBase} placeholder={listing.kind === 'weapon' ? 'Choose weapon…' : 'Choose armor…'} searchable
            options={(listing.kind === 'weapon' ? offers.weapons.filter(w => !w.rarity) : offers.armor.filter(a => !a.rarity && a.type !== 'shield'))
              .map(x => ({ value: x.id, label: x.name })).sort((a, b) => a.label.localeCompare(b.label))} />
        )}
        <Caption as="span" numeric className="whitespace-nowrap">{(it.weight * it.qty).toFixed(1)} lb</Caption>
        <NumberStepper label={`Quantity of ${it.name}`} value={it.qty} min={1} max={99} onChange={n => onChange({ qty: n })} />
        <ConfirmButton variant="ghost" label={`Drop ${it.name}`} idle={<Trash2 size="sm" />} armed="Drop" onConfirm={onDrop} />
      </EditControls>
      {open && (
        <Box column gap="sm" enter className="basis-full">
          {facts.length > 0 && <Caption>{facts.map(([k, v]) => `${k}: ${v}`).join(' · ')}</Caption>}
          {(def.description?.trim() || !facts.length) && <P tone="soft">{def.description?.trim() || 'No description recorded.'}</P>}
          <Row><PostButton name={it.name} onPost={onPost} /></Row>
        </Box>
      )}
    </InventoryRow>
  );
}

function SpellRow({ canEdit, spell: s, mod, dc, slotsLeft, onCast, onRoll, onRollD20, onRemove, prepared, onPrepare, onPost, outsideOf }: {
  canEdit: boolean; spell: SpellDef; mod: number; dc: number; slotsLeft: number[]; onCast: (lvl: number) => void;
  onRoll: (expr: string, label: string) => void; onRollD20: (expr: string, label: string, e: ReactMouseEvent) => void; onRemove: () => void; prepared: boolean; onPrepare: () => void; onPost: () => Promise<void>;
  /** The campaign ruleset this spell is outside of, if it is. */
  outsideOf?: Ruleset;
}) {
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen(o => !o);
  const castLevels = [s.level, ...Array.from({ length: 9 - s.level }, (_, i) => s.level + 1 + i)].filter(l => l >= 1 && (slotsLeft[l - 1] ?? 0) > 0);
  const [lvl, setLvl] = useState(castLevels[0] ?? s.level);
  return (
    <DisclosureCard onToggle={toggle}>
      <Row wrap gap="sm">
        {/* The basis keeps 8rem for the name, beside the prepared chip (6rem with its gap) when there is one: with less than
            this left, the controls after it break onto the next line. */}
        <Row grow gap="sm" className={s.level > 0 ? 'basis-56' : 'basis-32'}>
          {/* As wide as its text, so the chip follows the name. */}
          <Row className="min-w-0">
            <Disclosure open={open} onClick={toggle}>
              {/* One run of inline text, so a long name and its caption wrap together. */}
              <span className="min-w-0 text-sm">
                <P as="span" tone="parch">{s.name}</P>
                <Caption as="span"> · {s.school}{s.concentration ? ' · conc.' : ''}</Caption>
              </span>
            </Disclosure>
          </Row>
          {s.level > 0 && (
            <EditControls canEdit={canEdit}>
              <Chip selected={prepared} aria-label={`${s.name} prepared`} aria-pressed={prepared} onClick={onPrepare}>{prepared ? 'prepared' : 'not prepared'}</Chip>
            </EditControls>
          )}
        </Row>
        {outsideOf && <OutsideRulesetBadge ruleset={outsideOf} />}
        <EditControls canEdit={canEdit}>
          {s.damage && <Button size="sm" onClick={() => onRoll(s.damage!, `${s.name} (${s.damageType})`)}>{s.damage}</Button>}
          {s.healing && <Button size="sm" onClick={() => onRoll(`${s.healing}${fmtMod(mod)}`, `${s.name} healing`)}>{s.healing}{fmtMod(mod)}</Button>}
          {s.attack && <Button size="sm" onClick={e => onRollD20(`1d20${fmtMod(mod)}`, `${s.name} spell attack`, e)} onMouseDown={keepSelection}>hit {fmtMod(mod)}</Button>}
          {s.save && <Chip tone="muted">DC {dc}</Chip>}
          <ConfirmButton variant="ghost" label={`Forget ${s.name}`} idle={<X size="sm" />} armed="Forget?" onConfirm={onRemove} />
        </EditControls>
      </Row>
      {open && (
        <Box column gap="sm" enter className="mt-2">
          <Caption>{s.castingTime} · {s.range} · {s.components} · {s.duration}</Caption>
          <P tone="soft">{s.description}</P>
          <Row wrap className="mt-1">
            {s.level > 0 && (
              <>
                <EditControls canEdit={canEdit}>
                  <Dropdown label="Slot to cast with" width="md" value={lvl} onChange={setLvl}
                    options={castLevels.map(l => ({ value: l, label: `Level ${l} slot` }))} />
                  <Button variant="primary" size="sm" disabled={!castLevels.length} onClick={() => onCast(lvl)}><Zap size="sm" /> Cast</Button>
                </EditControls>
                {!castLevels.length && <Caption as="span">No slots left to cast this spell.</Caption>}
              </>
            )}
            <PostButton name={s.name} onPost={onPost} />
          </Row>
        </Box>
      )}
    </DisclosureCard>
  );
}

/** A feature row: a click on it opens its description; the usage marker sits beside the name and stays visible. */
function FeatureItem({ canEdit, feature: f, onUses, onPost }: { canEdit: boolean; feature: FeatureEntry; onUses: (used: number) => void; onPost: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen(o => !o);
  const tag = f.kind === 'race' ? f.source : f.kind === 'background' ? `${f.source} background` : `${f.source} ${f.level}`;
  const details = f.choices.filter(ch => ch.description);
  return (
    <FeatureRow onToggle={toggle}>
      <FeatureHead>
        {/* basis-56: the width at which the usage marker breaks onto its own line. */}
        <Row grow className="basis-56">
          <Disclosure open={open} onClick={toggle}>
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <P as="span" tone="parch">{f.name}</P>
              <Chip tone="muted">{tag}</Chip>
              {f.choices.map(ch => <Chip key={ch.name} tone="gold" title={ch.description}>{ch.name}</Chip>)}
              {f.pending && <Chip tone="muted">not chosen</Chip>}
            </span>
          </Disclosure>
        </Row>
        {f.uses && <EditControls canEdit={canEdit}><UsesMarker name={f.name} uses={f.uses} onChange={onUses} /></EditControls>}
      </FeatureHead>
      <Box hidden={!open} column gap="sm" enter className="mt-2">
        <P tone="soft">{f.description || 'No description recorded.'}</P>
        {details.map(ch => (
          <Caption key={ch.name}><Caption as="span" tone="gold">{ch.name}</Caption> · {ch.description}</Caption>
        ))}
        <Row><PostButton name={f.name} onPost={onPost} /></Row>
      </Box>
    </FeatureRow>
  );
}

/** Usage marker: checkboxes for a few uses, a counter for a pool (ki, sorcery points, Lay on Hands), or a
 *  counter of uses with the save DC they set (Relentless Rage). Max and recharge come from the derivation. */
function UsesMarker({ name, uses: u, onChange }: { name: string; uses: FeatureUses; onChange: (used: number) => void }) {
  if (u.unlimited) return <FeatureUsage recharge=""><Chip tone="muted">Unlimited</Chip></FeatureUsage>;
  const recharge = u.recharge === 'short' ? 'Short rest' : 'Long rest';
  return (
    <FeatureUsage recharge={recharge}>
      {u.kind === 'pips' && <UsePips label={name} max={u.max} used={u.used} onChange={onChange} />}
      {u.kind === 'pool' && (
        <>
          <NumberStepper label={`${name} ${u.unit ?? 'points'} left`} value={u.max - u.used} min={0} max={u.max} onChange={n => onChange(u.max - n)} />
          <Caption as="span" numeric className="whitespace-nowrap">/ {u.max}</Caption>
        </>
      )}
      {u.kind === 'dc' && (
        <>
          <NumberStepper label={`${name} uses since a rest`} value={u.used} min={0} max={u.max} onChange={onChange} />
          <Chip tone="gold">DC {(u.dc?.base ?? 10) + (u.dc?.step ?? 5) * u.used}</Chip>
        </>
      )}
    </FeatureUsage>
  );
}

function AddItem({ onAdd, onCustom, refs }: { onAdd: (k: 'weapon' | 'armor' | 'gear', id: string) => void; onCustom: (n: string) => void; refs: import('../../../shared/types').RefData }) {
  const [pick, setPick] = useState('');
  const [custom, setCustom] = useState('');
  // One list for the whole catalogue (about 600 entries with magic items): the kind and, for a magic item, its rarity
  // are in the label, and typing filters it.
  const options = useMemo(() => {
    const label = (name: string, kind: string, d: MagicProps) => `${name} (${d.rarity ? `${d.rarity} ${kind}` : kind})`;
    return [
      ...refs.equipment.weapons.map(d => ({ value: `weapon:${d.id}`, label: label(d.name, 'weapon', d) })),
      ...refs.equipment.armor.map(d => ({ value: `armor:${d.id}`, label: label(d.name, 'armor', d) })),
      ...refs.equipment.gear.map(d => ({ value: `gear:${d.id}`, label: d.rarity ? label(d.name, 'item', d) : d.name })),
    ].sort((a, b) => a.label.localeCompare(b.label));
  }, [refs.equipment]);
  return (
    <Grid columns={{ xs: 1, sm: '1fr auto' }}>
      <Dropdown label="Add equipment" searchable value={pick} onChange={v => { const [k, id] = v.split(':') as ['weapon' | 'armor' | 'gear', string]; onAdd(k, id); setPick(''); }} placeholder="Add equipment…" options={options} />
      <Row as="form" gap="xs" align="stretch" onSubmit={e => { e.preventDefault(); if (custom.trim()) { onCustom(custom.trim()); setCustom(''); } }}>
        <Input width="md" placeholder="Custom item" value={custom} onChange={e => setCustom(e.target.value)} maxLength={60} />
        <Button size="sm" type="submit" aria-label="Add custom item"><Plus size="sm" /></Button>
      </Row>
    </Grid>
  );
}

/** "d10", or "4d10 + 2d6" for a multiclass character's mixed hit dice. */
function hitDiceLabel(dice: number[]): string {
  const sizes = [...new Set(dice)];
  return sizes.length <= 1 ? `d${sizes[0] ?? ''}` : sizes.map(n => `${dice.filter(x => x === n).length}d${n}`).join(' + ');
}

/** Read-only XP inside the current level: the GM awards it from the table. Feeds the sheet's ProgressBar. */
function xpBarProps(xp: number, level: number) {
  const { current, next, pct } = xpProgress(xp, level);
  const fmt = (n: number) => n.toLocaleString();
  return {
    value: Math.round(pct),
    caption: next === null ? `${fmt(current)} XP · Max` : `${fmt(current)} / ${fmt(next)} XP`,
  };
}
