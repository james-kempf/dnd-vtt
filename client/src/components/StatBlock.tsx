// Classic parchment stat block. Attack bonuses and damage expressions are buttons that roll.
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { Dices, Trash2 } from '../ui/icons';
import type { MonsterAction, MonsterDef } from '../../../shared/types';
import { ABILITIES, abilityMod, fmtMod } from '../../../shared/rules';
import { bookAbbr, findSource } from '../../../shared/sources';
import { Box, ConfirmButton, Grid, KeyValueList, Row, type KeyValue, H2, P, Caption, keepSelection } from '../ui';

type Named = { name: string; desc: string };

// Headings: Cinzel and stat-block red come from `.statblock h2, h3`, so no library tone is set.
const HEADING_RULE = 'mt-3 border-b border-stat-red/40 pb-1';

// Parchment parts shared by the monster stat block and the spell, item and feature listings (components/Listings.tsx).

/** The parchment ground. Focusable so the keyboard can scroll the pane or dialog that holds it, and so a dialog opens at its top. `label` is the entry's name. `compact`: one of many in the log, which scrolls them itself: no focus stop, less padding. */
export function StatBlockFrame({ label, compact, children }: { label: string; compact?: boolean; children: ReactNode }) {
  return (
    <Box as="article" aria-label={label} enter tabIndex={compact ? undefined : 0}
      className={compact ? '@container statblock p-3 space-y-2 break-words' : '@container statblock p-5 md:p-6 space-y-2'}>
      {children}
    </Box>
  );
}

/** The entry's name: the printed page's title, a stat-block-only step one size above H2 so it outranks the section headings. */
export function StatBlockTitle({ children }: { children: ReactNode }) {
  return <h2 className="text-2xl leading-tight">{children}</h2>;
}

/** The italic line under the title: a monster's size, type and alignment, or a spell's level and school. */
export function StatBlockTypeLine({ children }: { children: ReactNode }) {
  return <P className="italic text-stat-ink/75">{children}</P>;
}

/** "Source: Player's Handbook (PHB)", or the given label (homebrew has no book). */
export function StatBlockSource({ book, label }: { book?: string; label?: string }) {
  const text = label ?? (book ? `${findSource(book)?.name ?? book} (${bookAbbr(book)})` : '');
  return text ? <Caption tone="inherit" className="text-stat-ink/75">Source: {text}</Caption> : null;
}

/** The red-to-brass divider between blocks. */
export function StatBlockRule() {
  return <div className="sb-rule" />;
}

export function SectionHeading({ children }: { children: ReactNode }) {
  return <H2 as="h3" tone="inherit" className={HEADING_RULE}>{children}</H2>;
}

// The seed keeps reactions and legendary actions in the trait and action lists, marked by name:
// a trait "Legendary Actions" (the introduction), actions "Legendary: …" (the options) and traits "Reaction: …".
const LEGENDARY_INTRO = 'Legendary Actions';
const LEGENDARY_PREFIX = 'Legendary: ';
const REACTION_PREFIX = 'Reaction: ';

function sections(m: MonsterDef) {
  const strip = <T extends Named>(e: T, prefix: string): T => ({ ...e, name: e.name.slice(prefix.length) });
  return {
    traits: m.traits.filter(t => t.name !== LEGENDARY_INTRO && !t.name.startsWith(REACTION_PREFIX)),
    actions: m.actions.filter(a => !a.name.startsWith(LEGENDARY_PREFIX)),
    reactions: m.traits.filter(t => t.name.startsWith(REACTION_PREFIX)).map(t => strip(t, REACTION_PREFIX)),
    legendaryIntro: m.traits.find(t => t.name === LEGENDARY_INTRO)?.desc ?? '',
    legendary: m.actions.filter(a => a.name.startsWith(LEGENDARY_PREFIX)).map(a => strip(a, LEGENDARY_PREFIX)),
  };
}

// XP by challenge rating (SRD). A CR outside the table (a custom monster's free text) shows no XP or proficiency.
const XP: Record<string, number> = {
  '0': 10, '1/8': 25, '1/4': 50, '1/2': 100, '1': 200, '2': 450, '3': 700, '4': 1100, '5': 1800, '6': 2300, '7': 2900,
  '8': 3900, '9': 5000, '10': 5900, '11': 7200, '12': 8400, '13': 10000, '14': 11500, '15': 13000, '16': 15000,
  '17': 18000, '18': 20000, '19': 22000, '20': 25000, '21': 33000, '22': 41000, '23': 50000, '24': 62000,
  '25': 75000, '26': 90000, '27': 105000, '28': 120000, '29': 135000, '30': 155000,
};

function challenge(cr: string): { xp: number; pb: number } | null {
  const key = cr.trim();
  if (!(key in XP)) return null;
  const n = key.includes('/') ? 0 : Number(key);
  return { xp: XP[key], pb: Math.max(2, 2 + Math.floor((n - 1) / 4)) };
}

// Spell lists come as lines: "* 1st level (4 slots): …" for prepared spells, "At will: …", "3/day each: …" or
// "Cantrips (at will): …" for others. A "* " line counts only with a short "Label: " (a footnote such as the archmage's
// "* The archmage casts these spells on itself before combat." stays prose); without it, the label must name a level,
// at will or /day.
const SPELL_LINE = /^(?:\* (?=[^:]{1,40}: )|(?=[^:]{0,40}(?:level|at will|\/day)[^:]{0,40}: ))/i;
const LEAD = /^\*\*(.+?)\*\*\s*(.*)$/;

/** Splits lines into runs, in source order: each run of consecutive spell lines becomes one list. */
function runs(lines: string[]) {
  const out: { spells: boolean; lines: string[] }[] = [];
  for (const l of lines) {
    const spells = SPELL_LINE.test(l);
    const last = out[out.length - 1];
    if (spells && last?.spells) last.lines.push(l);
    else out.push({ spells, lines: [l] });
  }
  return out;
}

/** A trait or action: its name (when given) runs into the first paragraph; later lines become paragraphs or spell lists. */
export function StatBlockEntry({ name, desc, children }: { name?: string; desc: string; children?: ReactNode }) {
  const [first = '', ...rest] = desc.split('\n').map(l => l.trim()).filter(Boolean);
  return (
    <div className="space-y-1">
      <p>{name && <span className="sb-tag italic">{name}.</span>} {first}</p>
      {runs(rest).map((run, i) => run.spells ? (
        <ul key={i} className="pl-3 space-y-0.5">
          {run.lines.map(l => {
            const line = l.replace(/^\* /, '');
            const at = line.indexOf(': ');
            return <li key={line}>{at > 0 ? <><span className="italic">{line.slice(0, at)}:</span> {line.slice(at + 2)}</> : line}</li>;
          })}
        </ul>
      ) : run.lines.map(l => {
        const lead = LEAD.exec(l);
        return <p key={`${i}-${l}`}>{lead ? <><span className="sb-tag italic">{lead[1]}</span> {lead[2]}</> : l}</p>;
      }))}
      {children}
    </div>
  );
}

type OnRoll = (expr: string, label: string, e?: ReactMouseEvent) => void;

function Rolls({ m, a, onRoll }: { m: MonsterDef; a: MonsterAction; onRoll: OnRoll }) {
  if (a.kind !== 'attack' || (a.attackBonus === undefined && !a.damage)) return null;
  return (
    <Row wrap gap="md">
      {a.attackBonus !== undefined && (
        // The event goes along only on the d20 roll, so Ctrl/Shift+click can set advantage or disadvantage.
        <button type="button" className="sb-roll" onMouseDown={keepSelection} onClick={e => onRoll(`1d20${a.attackBonus! >= 0 ? '+' : ''}${a.attackBonus}`, `${m.name} — ${a.name} (to hit)`, e)}>
          <Dices size="sm" /> {fmtMod(a.attackBonus)} to hit
        </button>
      )}
      {a.damage && (
        // Labelled by the action, not one damage type: many attacks add a second type (bite piercing plus fire).
        <button type="button" className="sb-roll" onClick={() => onRoll(a.damage!, `${m.name} — ${a.name} damage`)}>
          <Dices size="sm" /> {a.damage} damage
        </button>
      )}
    </Row>
  );
}

const blank = (s?: string) => !s?.trim();

export default function StatBlock({ m, onRoll, onDelete }: {
  m: MonsterDef; onRoll: OnRoll; onDelete?: () => void;
}) {
  const s = sections(m);
  const cr = challenge(m.cr);
  const vitals: KeyValue[] = [
    ['Armor Class', `${m.ac}${m.acNote ? ` (${m.acNote})` : ''}`], ['Hit Points', `${m.hp} (${m.hpFormula})`], ['Speed', m.speed],
  ];
  const properties: [string, string | undefined][] = [
    ['Damage Vulnerabilities', m.damageVulnerabilities], ['Damage Resistances', m.damageResistances],
    ['Damage Immunities', m.damageImmunities], ['Condition Immunities', m.conditionImmunities],
  ];
  const details: KeyValue[] = [
    ...properties.filter((p): p is [string, string] => !blank(p[1])),
    ['Senses', m.senses], ['Languages', m.languages],
    ['Challenge', `${m.cr}${cr ? ` (${cr.xp.toLocaleString('en-US')} XP)` : ''}`],
    ...(cr ? [['Proficiency Bonus', fmtMod(cr.pb)] as const] : []),
  ];
  return (
    <StatBlockFrame label={m.name}>
      <Row align="start" gap="md">
        <Box minWidth0 className="flex-1">
          <StatBlockTitle>{m.name}</StatBlockTitle>
          <StatBlockTypeLine>{m.size} {m.type}, {m.alignment}</StatBlockTypeLine>
          <StatBlockSource book={m.book} />
        </Box>
        {m.portrait && <img src={m.portrait} alt="" className="h-16 w-16 rounded-[var(--radius-soft)] object-cover border border-stat-rule" />}
      </Row>
      <StatBlockRule />
      <KeyValueList items={vitals} />
      <StatBlockRule />
      {/* Three across in a narrow block (a dialog on a phone) so "14 (+2)" never breaks; six across from 384px. */}
      <Grid columns={{ xs: 3, '@sm': 6 }} gap="none" rowGap="sm" className="text-center text-sm">
        {ABILITIES.map(a => (
          <div key={a}>
            <Caption tone="inherit" className="uppercase font-semibold text-stat-red">{a}</Caption>
            <P className="whitespace-nowrap">{m.abilities[a]} ({fmtMod(abilityMod(m.abilities[a]))})</P>
          </div>
        ))}
      </Grid>
      <StatBlockRule />
      <KeyValueList items={details} />
      {s.traits.length > 0 && <StatBlockRule />}
      {s.traits.map(t => <StatBlockEntry key={t.name} {...t} />)}
      {s.actions.length > 0 && (
        <section className="space-y-2">
          <SectionHeading>Actions</SectionHeading>
          {s.actions.map(a => <StatBlockEntry key={a.name} {...a}><Rolls m={m} a={a} onRoll={onRoll} /></StatBlockEntry>)}
        </section>
      )}
      {s.reactions.length > 0 && (
        <section className="space-y-2">
          <SectionHeading>Reactions</SectionHeading>
          {s.reactions.map(r => <StatBlockEntry key={r.name} {...r} />)}
        </section>
      )}
      {(s.legendary.length > 0 || s.legendaryIntro) && (
        <section className="space-y-2">
          <SectionHeading>Legendary Actions</SectionHeading>
          {s.legendaryIntro && <p>{s.legendaryIntro}</p>}
          {s.legendary.map(a => <StatBlockEntry key={a.name} {...a}><Rolls m={m} a={a} onRoll={onRoll} /></StatBlockEntry>)}
        </section>
      )}
      {onDelete && (
        <Row wrap align="stretch" className="pt-3">
          {onDelete && <ConfirmButton variant="danger" idle={<><Trash2 size="sm" /> Delete custom monster</>} armed="Delete?" onConfirm={onDelete} />}
        </Row>
      )}
    </StatBlockFrame>
  );
}
