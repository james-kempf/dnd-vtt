// Content registry: one schema per kind of reference content (spells, feats, races, backgrounds, classes,
// subclasses, class options, conditions, weapons, armor, gear (magic items are those with a rarity), monsters). A schema lists the fields of the shape in shared/types.ts that the
// existing consumers read (Spells tab, builder, level-up, sheet derivation, stat block), so the homebrew form
// is generated from it and `validateContent` turns form input into exactly that shape. The server validates every
// homebrew write with the same function; tools/content-check.ts checks that every SRD seed entry passes and comes
// back unchanged. `mergeHomebrew` adds a campaign's homebrew to the SRD RefData.
import { ABILITIES, ABILITY_NAMES, SKILLS, type Ability } from './rules';
import { SOURCES, TWIN_SUFFIX } from './sources';
import { MAGIC_ITEM_RARITIES, WEAPON_MASTERIES } from './types';
import type {
  ContentDataMap, ContentEntry, ContentType, FeatureDef, HomebrewSubclass, OptionGroupDef, RefData, SubclassDef, UsesDef,
} from './types';

export const CONTENT_TYPES: readonly ContentType[] = ['spell', 'feat', 'race', 'background', 'class', 'subclass', 'option', 'condition', 'weapon', 'armor', 'gear', 'monster'];
/** Homebrew ids start with this (custom monsters keep their `custom-` prefix); no SRD id does. */
export const HOMEBREW_PREFIX = 'hb-';

export type FieldKind =
  | 'text' | 'longtext' | 'number' | 'select' | 'multiselect' | 'boolean'
  /** Free-form list of short strings (languages, weapon properties). */
  | 'tags'
  /** Repeatable sub-records (features, traits, actions, spell grants): `fields` describes one item. */
  | 'list'
  /** A nested object (area of effect, prerequisite, spellcasting): `fields` describes it. */
  | 'group'
  /** One number per character level, 1 to 20 (cantrips known, spells known). */
  | 'levels'
  /** A feature's limited uses (UsesDef). */
  | 'uses'
  /** An uploaded image URL (token art). */
  | 'image';

export interface FieldOption { value: string; label: string }
/** Options read from the reference data at hand (SRD plus the campaign's homebrew). `groupOptions` lists the
 *  options of the group named by the record's own `group` field (a feature choice). */
export type OptionSource = 'classes' | 'optionGroups' | 'groupOptions' | 'feats' | 'spells';

export interface FieldDef {
  key: string; label: string; kind: FieldKind;
  /** Must not be empty: text not blank, a choice made, at least one item. */
  required?: boolean;
  /** Not required (stored empty) when this boolean key of the same record is true (a generic magic weapon has no stats of its own). */
  unlessKey?: string;
  /** Left out of the stored object when empty (the type's optional `?:` fields). */
  optional?: boolean;
  /** Stored as null when empty (the type's `| null` fields). */
  nullable?: boolean;
  /** Not shown in the form, but kept (feature ids, a class's SRD subclasses). */
  hidden?: boolean;
  min?: number; max?: number;
  /** Numbers are whole unless this is false. */
  integer?: boolean;
  maxLength?: number;
  /** For select and multiselect. `numeric` stores the chosen values as numbers. */
  options?: readonly FieldOption[] | OptionSource;
  numeric?: boolean;
  /** For list and group. */
  fields?: FieldDef[];
  /** For list: what one item is called ("feature"), and the most items. */
  itemLabel?: string;
  maxItems?: number;
  /** For levels: entries may be blank, stored as null (unlimited uses at that level). */
  nullItems?: boolean;
  help?: string;
  placeholder?: string;
  /** Initial value for a new entry. */
  default?: unknown;
  /** Spans the whole form row (long text, lists). Set automatically for the wide kinds. */
  wide?: boolean;
}

export interface ContentSchema {
  type: ContentType;
  label: string;
  plural: string;
  fields: FieldDef[];
  /** Cross-field checks and derived values (feature ids), run after the fields validate. */
  finalize?: (value: Record<string, any>, ctx: ValidateCtx) => void; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export type ContentErrors = Record<string, string>;
export type Validation<T> = { ok: true; value: T } | { ok: false; errors: ContentErrors };
export interface ValidateCtx { refs?: RefData; errors: ContentErrors }

// ---------- option lists ----------
const opts = (values: readonly string[], label: (v: string) => string = v => v): FieldOption[] => values.map(v => ({ value: v, label: label(v) }));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const ABILITY_OPTIONS = opts(ABILITIES, a => ABILITY_NAMES[a as Ability]);
export const SKILL_OPTIONS: FieldOption[] = SKILLS.map(s => ({ value: s.id, label: s.name }));
export const SPELL_SCHOOLS = opts(['Abjuration', 'Conjuration', 'Divination', 'Enchantment', 'Evocation', 'Illusion', 'Necromancy', 'Transmutation']);
export const DAMAGE_TYPES = opts(['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'], cap);
const SIZES = opts(['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan']);
const LEVEL_OPTIONS: FieldOption[] = Array.from({ length: 20 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));
const SPELL_LEVELS: FieldOption[] = Array.from({ length: 10 }, (_, i) => ({ value: String(i), label: i === 0 ? 'Cantrip' : `Level ${i}` }));

/** The options of a select or multiselect field, from the field itself or from the reference data.
 *  `record` is the record the field sits in (for `groupOptions`). */
export function fieldOptions(f: FieldDef, refs?: RefData | null, record?: Record<string, unknown>): FieldOption[] | null {
  if (Array.isArray(f.options)) return f.options as FieldOption[];
  if (!refs) return null;
  if (f.options === 'classes') return refs.classes.map(c => ({ value: c.id, label: c.name }));
  if (f.options === 'optionGroups') return refs.options.map(g => ({ value: g.id, label: g.name }));
  if (f.options === 'feats') return refs.feats.map(x => ({ value: x.id, label: x.name }));
  if (f.options === 'spells') return refs.spells.map(x => ({ value: x.id, label: x.name }));
  if (f.options === 'groupOptions') return (refs.options.find(g => g.id === record?.group)?.options ?? []).map(o => ({ value: o.id, label: o.name }));
  return null;
}

// ---------- shared field sets ----------
/** The fields that make a weapon, armor or gear entry a magic item (a rarity marks it). */
const MAGIC_FIELDS: FieldDef[] = [
  { key: 'rarity', label: 'Rarity', kind: 'select', optional: true, options: opts(MAGIC_ITEM_RARITIES, cap), help: 'Set for a magic item.' },
  { key: 'itemType', label: 'Item type', kind: 'text', optional: true, maxLength: 80, placeholder: 'Wondrous item' },
  { key: 'attunement', label: 'Requires attunement', kind: 'boolean', optional: true },
  { key: 'attunementReq', label: 'Attunement by', kind: 'text', optional: true, maxLength: 120, placeholder: 'by a wizard' },
  { key: 'description', label: 'Description', kind: 'longtext', optional: true, maxLength: 8000 },
];
const BONUS: FieldDef = { key: 'bonus', label: 'Magic bonus', kind: 'number', optional: true, min: 1, max: 3 };
/** Magic fields go together: attunement details need attunement, and a bonus or description needs a rarity. */
const magicChecks: ContentSchema['finalize'] = (v, ctx) => {
  if (v.attunementReq && !v.attunement) ctx.errors.attunement ??= 'An attunement requirement needs attunement.';
  if ((v.attunement || v.bonus || v.description || v.itemType) && !v.rarity) ctx.errors.rarity ??= 'A magic item needs a rarity.';
};

const NAME: FieldDef = { key: 'name', label: 'Name', kind: 'text', required: true, maxLength: 80 };
const FEATURE_ID: FieldDef = { key: 'id', label: 'Id', kind: 'text', optional: true, hidden: true };
/** The sourcebook (shared/sources.ts). Blank: SRD 5.1, or homebrew. */
export const BOOK_OPTIONS: FieldOption[] = SOURCES.map(b => ({ value: b.id, label: `${b.name} (${b.abbr})` }));
const BOOK: FieldDef = { key: 'book', label: 'Sourcebook', kind: 'select', optional: true, options: BOOK_OPTIONS };

const GRANT_FIELDS: FieldDef[] = [
  { key: 'label', label: 'Pick label', kind: 'text', required: true, maxLength: 80, placeholder: 'Bonus cantrip' },
  { key: 'count', label: 'Spells', kind: 'number', min: 1, max: 20, default: 1 },
  { key: 'level', label: 'Spell level', kind: 'number', optional: true, min: 0, max: 9, help: 'Blank: any level you have slots for.' },
  { key: 'cantrip', label: 'Cantrips only', kind: 'boolean', optional: true },
  { key: 'anyClass', label: 'From any class list', kind: 'boolean', optional: true },
  { key: 'fromKnown', label: 'Among spells already known', kind: 'boolean', optional: true },
  { key: 'countsAsKnown', label: 'Counts as spells known', kind: 'boolean', optional: true },
];

/** A class or subclass feature (FeatureDef). `level` is the class level it is gained at. */
const CLASS_FEATURE_FIELDS: FieldDef[] = [
  FEATURE_ID,
  { key: 'level', label: 'Level', kind: 'number', min: 1, max: 20, default: 1 },
  { key: 'name', label: 'Name', kind: 'text', required: true, maxLength: 80 },
  { key: 'description', label: 'Description', kind: 'longtext', maxLength: 4000 },
  { key: 'uses', label: 'Limited uses', kind: 'uses', optional: true },
  { key: 'choice', label: 'Option choice', kind: 'group', optional: true, help: 'Choose options from a class option group (Fighting Style, invocations).', fields: [
    { key: 'group', label: 'Option group', kind: 'select', required: true, options: 'optionGroups' },
    { key: 'count', label: 'Choose', kind: 'number', min: 1, max: 10, default: 1 },
    { key: 'options', label: 'Only these options', kind: 'multiselect', optional: true, options: 'groupOptions', help: 'Choose none to offer the whole group.' },
  ] },
  { key: 'expertise', label: 'Expertise picks', kind: 'number', optional: true, min: 1, max: 18 },
  { key: 'skills', label: 'Skill proficiency picks', kind: 'number', optional: true, min: 1, max: 18 },
  { key: 'grants', label: 'Spell picks', kind: 'list', optional: true, itemLabel: 'spell pick', maxItems: 10, fields: GRANT_FIELDS },
  { key: 'asi', label: 'Ability Score Improvement (or a feat)', kind: 'boolean', optional: true },
  { key: 'subclass', label: 'Subclass is chosen here', kind: 'boolean', optional: true },
  { key: 'armor', label: 'Armor proficiencies gained', kind: 'tags', optional: true },
  { key: 'weapons', label: 'Weapon proficiencies gained', kind: 'tags', optional: true, help: 'simple, martial, or weapon names' },
  { key: 'featChoice', label: 'Grants a feat', kind: 'select', optional: true, help: 'Choose a feat of this category (2024 Fighting Style, Epic Boon).',
    options: [{ value: 'fighting-style', label: 'Fighting Style feat' }, { value: 'epic-boon', label: 'Epic Boon feat' }] },
  { key: 'effect', label: 'Sheet effect', kind: 'select', optional: true, help: 'A rule the sheet applies once the feature is gained.',
    options: [
      { value: 'unarmored-defense-con', label: 'Unarmored Defense (10 + DEX + CON)' },
      { value: 'unarmored-defense-wis', label: 'Unarmored Defense (10 + DEX + WIS)' },
      { value: 'unarmored-defense-cha', label: 'Unarmored Defense (10 + DEX + CHA)' },
      { value: 'fast-movement', label: 'Fast Movement (+10 ft, not in heavy armor)' },
      { value: 'unarmored-movement', label: 'Unarmored Movement (+10 to +30 ft)' },
      { value: 'all-saves', label: 'Proficient in all saving throws' },
      { value: 'jack-of-all-trades', label: 'Jack of All Trades (half proficiency on other checks)' },
      { value: 'draconic-resilience', label: 'Draconic Resilience (10 + DEX + CHA, +1 HP per level)' },
      { value: 'aura-of-protection', label: 'Aura of Protection (+CHA to saves)' },
    ] },
  { key: 'scoreBonus', label: 'Ability score bonus', kind: 'group', optional: true, help: 'Raises abilities past 20 (Primal Champion).', fields: [
    { key: 'abilities', label: 'Abilities', kind: 'multiselect', required: true, options: ABILITY_OPTIONS },
    { key: 'amount', label: 'Increase', kind: 'number', min: 1, max: 10, default: 4 },
    { key: 'max', label: 'New maximum', kind: 'number', min: 1, max: 30, default: 24 },
  ] },
  { key: 'saves', label: 'Saving throw proficiencies gained', kind: 'multiselect', optional: true, options: ABILITY_OPTIONS },
  { key: 'alwaysPrepared', label: 'Always-prepared spells', kind: 'multiselect', optional: true, options: 'spells',
    help: 'Always prepared once the feature is gained; they do not count against the prepared limit.' },
  { key: 'spellLists', label: 'Extra spell lists', kind: 'multiselect', optional: true, options: 'classes',
    help: "Other classes' lists this class may also learn and prepare from (Magical Secrets)." },
  { key: 'listSpells', label: 'Extra spells', kind: 'multiselect', optional: true, options: 'spells',
    help: 'Single spells this class may also learn and prepare once the feature is gained.' },
];

/** A racial trait (FeatureDef without choices). `level` is the character level it needs. */
const TRAIT_FIELDS: FieldDef[] = [
  FEATURE_ID,
  { key: 'level', label: 'Character level', kind: 'number', min: 1, max: 20, default: 1 },
  { key: 'name', label: 'Name', kind: 'text', required: true, maxLength: 80 },
  { key: 'description', label: 'Description', kind: 'longtext', maxLength: 4000 },
  { key: 'uses', label: 'Limited uses', kind: 'uses', optional: true },
];

const SUBCLASS_FIELDS: FieldDef[] = [
  { key: 'id', label: 'Id', kind: 'text', required: true, hidden: true },
  NAME,
  { key: 'description', label: 'Description', kind: 'longtext', maxLength: 4000 },
  { key: 'features', label: 'Features', kind: 'list', itemLabel: 'feature', maxItems: 60, fields: CLASS_FEATURE_FIELDS },
  BOOK,
];

// ---------- feature ids ----------
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'feature';

/** Gives each feature (or class option) without an id one built from the owner's id (as the seed does:
 *  `fiend-dark-one-s-blessing-1`), and reports ids used twice. Ids key spent uses, level choices and chosen
 *  options, so an existing id is never changed. */
function fillFeatureIds(owner: string, features: { id: string; name: string; level?: number }[] | undefined, path: string, ctx: ValidateCtx, withLevel = true, taken = new Set<string>(), noun = 'feature') {
  if (!features) return;
  features.forEach((f, i) => {
    if (!f.id) {
      if (!owner) return; // a client-side check before the server has assigned the entry's id
      const base = `${owner}-${slug(f.name)}${withLevel ? `-${f.level}` : ''}`;
      let id = base;
      for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
      f.id = id;
    }
    if (taken.has(f.id)) ctx.errors[`${path}.${i}.name`] ??= `Another ${noun} has the same id; rename one of them.`;
    taken.add(f.id);
  });
}

// ---------- schemas ----------
export const CONTENT_SCHEMAS: Record<ContentType, ContentSchema> = {
  spell: {
    type: 'spell', label: 'Spell', plural: 'Spells',
    fields: [
      NAME,
      { key: 'level', label: 'Level', kind: 'select', numeric: true, options: SPELL_LEVELS, default: 1 },
      { key: 'school', label: 'School', kind: 'select', required: true, options: SPELL_SCHOOLS, default: 'Evocation' },
      { key: 'castingTime', label: 'Casting time', kind: 'text', required: true, maxLength: 200, default: '1 action' },
      { key: 'range', label: 'Range', kind: 'text', required: true, maxLength: 80, default: '60 ft' },
      { key: 'components', label: 'Components', kind: 'text', required: true, maxLength: 500, default: 'V, S' },
      { key: 'duration', label: 'Duration', kind: 'text', required: true, maxLength: 80, default: 'Instantaneous' },
      { key: 'concentration', label: 'Concentration', kind: 'boolean' },
      { key: 'ritual', label: 'Ritual', kind: 'boolean' },
      { key: 'classes', label: 'Class lists', kind: 'multiselect', options: 'classes', help: 'Classes that can learn it. Leave empty for spells granted only through feature or option spell lists.' },
      { key: 'description', label: 'Description', kind: 'longtext', required: true, maxLength: 8000 },
      { key: 'damage', label: 'Damage', kind: 'text', optional: true, maxLength: 40, placeholder: '3d6' },
      { key: 'damageType', label: 'Damage type', kind: 'select', optional: true, options: DAMAGE_TYPES },
      { key: 'healing', label: 'Healing', kind: 'text', optional: true, maxLength: 40, placeholder: '1d8' },
      { key: 'save', label: 'Saving throw', kind: 'select', optional: true, options: ABILITY_OPTIONS },
      { key: 'attack', label: 'Spell attack roll', kind: 'boolean', optional: true },
      { key: 'aoe', label: 'Area of effect', kind: 'group', optional: true, fields: [
        { key: 'shape', label: 'Shape', kind: 'select', required: true, options: opts(['cone', 'circle', 'cube', 'line'], cap) },
        { key: 'size', label: 'Size (ft)', kind: 'number', min: 1, max: 1000, default: 15 },
        { key: 'width', label: 'Width (ft, lines)', kind: 'number', optional: true, min: 1, max: 100 },
      ] },
      BOOK,
    ],
  },
  feat: {
    type: 'feat', label: 'Feat', plural: 'Feats',
    fields: [
      NAME,
      { key: 'description', label: 'Description', kind: 'longtext', required: true, maxLength: 8000 },
      { key: 'category', label: 'Category', kind: 'select', optional: true, help: 'Blank: offered at any Ability Score Improvement.',
        options: [{ value: 'origin', label: 'Origin (from a background)' }, { value: 'general', label: 'General' },
          { value: 'fighting-style', label: 'Fighting Style' }, { value: 'epic-boon', label: 'Epic Boon (level 19+)' }] },
      { key: 'prereq', label: 'Prerequisite', kind: 'group', optional: true, fields: [
        { key: 'ability', label: 'Ability', kind: 'select', optional: true, options: ABILITY_OPTIONS },
        { key: 'min', label: 'Minimum score', kind: 'number', optional: true, min: 1, max: 30 },
        { key: 'level', label: 'Character level', kind: 'number', optional: true, min: 1, max: 20 },
      ] },
      { key: 'prereqText', label: 'Other prerequisite', kind: 'text', optional: true, maxLength: 200, placeholder: 'Spellcasting feature' },
      { key: 'asi', label: 'Ability increase', kind: 'group', optional: true, help: 'One ability is fixed; several are a choice when the feat is taken.', fields: [
        { key: 'abilities', label: 'Abilities', kind: 'multiselect', required: true, options: ABILITY_OPTIONS },
        { key: 'amount', label: 'Increase', kind: 'number', optional: true, min: 1, max: 2, placeholder: '1' },
        { key: 'max', label: 'Maximum score', kind: 'number', optional: true, min: 1, max: 30, placeholder: '20 (Epic Boons 30)' },
        { key: 'save', label: 'Also grants that saving throw', kind: 'boolean', optional: true },
      ] },
      BOOK,
    ],
    finalize: (v, ctx) => {
      const p = v.prereq as { ability?: string; min?: number; level?: number } | undefined;
      if (!p) return;
      if (p.ability && p.min === undefined) ctx.errors['prereq.min'] ??= 'Enter the minimum score.';
      if (p.min !== undefined && !p.ability) ctx.errors['prereq.ability'] ??= 'Choose the ability.';
      if (!Object.keys(p).length) delete v.prereq;
    },
  },
  race: {
    type: 'race', label: 'Race', plural: 'Races',
    fields: [
      NAME,
      { key: 'asi', label: 'Ability score increases', kind: 'group', help: 'Leave an ability blank for no increase.',
        fields: ABILITIES.map(a => ({ key: a, label: a.toUpperCase(), kind: 'number' as const, optional: true, min: -5, max: 5 })) },
      { key: 'speed', label: 'Speed (ft)', kind: 'number', min: 0, max: 120, default: 30 },
      { key: 'size', label: 'Size', kind: 'select', required: true, options: SIZES, default: 'Medium' },
      { key: 'darkvision', label: 'Darkvision (ft)', kind: 'number', min: 0, max: 300, default: 0 },
      { key: 'languages', label: 'Languages', kind: 'tags', default: ['Common'] },
      { key: 'traits', label: 'Trait summary', kind: 'tags', help: 'Short lines shown in the builder.' },
      { key: 'features', label: 'Traits', kind: 'list', optional: true, itemLabel: 'trait', maxItems: 40, fields: TRAIT_FIELDS },
      BOOK,
    ],
    finalize: (v, ctx) => fillFeatureIds(v.id, v.features, 'features', ctx, false),
  },
  background: {
    type: 'background', label: 'Background', plural: 'Backgrounds',
    fields: [
      NAME,
      { key: 'skills', label: 'Skill proficiencies', kind: 'multiselect', options: SKILL_OPTIONS },
      { key: 'tools', label: 'Tool proficiencies', kind: 'tags' },
      { key: 'languages', label: 'Extra languages', kind: 'number', min: 0, max: 10, default: 0 },
      { key: 'feature', label: 'Feature name', kind: 'text', required: true, maxLength: 80 },
      { key: 'featureDescription', label: 'Feature description', kind: 'longtext', optional: true, maxLength: 4000 },
      { key: 'abilityOptions', label: 'Ability score options', kind: 'multiselect', optional: true, options: ABILITY_OPTIONS,
        help: '2024 backgrounds: three abilities that take +2/+1 or +1/+1/+1.' },
      { key: 'originFeat', label: 'Origin feat', kind: 'multiselect', optional: true, options: 'feats', help: 'Two or more: the player chooses one.' },
      BOOK,
    ],
    finalize: (v, ctx) => {
      if (v.abilityOptions && v.abilityOptions.length !== 3) ctx.errors.abilityOptions ??= 'Choose exactly three abilities.';
    },
  },
  class: {
    type: 'class', label: 'Class', plural: 'Classes',
    fields: [
      NAME,
      { key: 'hitDie', label: 'Hit die', kind: 'select', numeric: true, options: [6, 8, 10, 12].map(n => ({ value: String(n), label: `d${n}` })), default: 8 },
      { key: 'primary', label: 'Primary abilities', kind: 'multiselect', required: true, options: ABILITY_OPTIONS },
      { key: 'saves', label: 'Saving throw proficiencies', kind: 'multiselect', options: ABILITY_OPTIONS },
      { key: 'caster', label: 'Spellcaster', kind: 'select', required: true, default: 'none',
        options: [{ value: 'full', label: 'Full caster' }, { value: 'half', label: 'Half caster' }, { value: 'artificer', label: 'Half caster, rounded up (artificer)' },
          { value: 'pact', label: 'Pact magic' }, { value: 'surge', label: 'Visceral surge (one slot level, short rest)' }, { value: 'none', label: 'None' }] },
      { key: 'spellList', label: 'Uses the spell list of', kind: 'select', optional: true, options: 'classes', help: 'Blank: its own list.' },
      { key: 'spellAbility', label: 'Spellcasting ability', kind: 'select', nullable: true, options: ABILITY_OPTIONS },
      { key: 'armor', label: 'Armor proficiencies', kind: 'tags', help: 'light, medium, heavy, shields' },
      { key: 'weapons', label: 'Weapon proficiencies', kind: 'tags', help: 'simple, martial, or weapon names' },
      { key: 'skillChoices', label: 'Skills to choose', kind: 'number', min: 0, max: 18, default: 2 },
      { key: 'skills', label: 'Skill list', kind: 'multiselect', options: SKILL_OPTIONS },
      { key: 'startingEquipment', label: 'Starting equipment', kind: 'tags' },
      { key: 'features', label: 'Feature summary', kind: 'tags', help: 'Short lines shown in the builder.' },
      { key: 'subclassLevel', label: 'Subclass at level', kind: 'number', optional: true, min: 1, max: 20 },
      { key: 'subclassLabel', label: 'Subclass name', kind: 'text', optional: true, maxLength: 60, placeholder: 'Martial Archetype' },
      { key: 'asiLevels', label: 'ASI levels', kind: 'multiselect', optional: true, numeric: true, options: LEVEL_OPTIONS, help: 'For reference; the ASI itself comes from a feature with "Ability Score Improvement" ticked.' },
      { key: 'spellcasting', label: 'Spells known and prepared', kind: 'group', nullable: true, fields: [
        { key: 'style', label: 'Style', kind: 'select', required: true,
          options: [{ value: 'known', label: 'Known (fixed list)' }, { value: 'prepared', label: 'Prepared daily' }, { value: 'spellbook', label: 'Spellbook' }] },
        { key: 'cantrips', label: 'Cantrips known', kind: 'levels', optional: true, min: 0, max: 20 },
        { key: 'known', label: 'Spells known', kind: 'levels', optional: true, min: 0, max: 50 },
        { key: 'swap', label: 'May replace one known spell on level-up', kind: 'boolean', optional: true },
        { key: 'prepared', label: 'Prepared spells (2024 table)', kind: 'levels', optional: true, min: 0, max: 50, help: 'Most leveled spells prepared at once.' },
      ] },
      { key: 'masteries', label: 'Weapon masteries', kind: 'levels', optional: true, min: 0, max: 20, help: 'Weapon kinds whose mastery property is known (2024).' },
      { key: 'masteryMelee', label: 'Melee weapons only for mastery', kind: 'boolean', optional: true },
      { key: 'progression', label: 'Features by level', kind: 'list', itemLabel: 'feature', maxItems: 120, fields: CLASS_FEATURE_FIELDS },
      // Homebrew subclasses are their own entries (type subclass); this keeps a seed class's own list intact.
      { key: 'subclasses', label: 'Subclasses', kind: 'list', optional: true, hidden: true, fields: SUBCLASS_FIELDS },
      BOOK,
    ],
    finalize: (v, ctx) => {
      if (v.spellList && v.spellList === v.id) delete v.spellList;
      if (v.caster !== 'none' && !v.spellAbility) ctx.errors.spellAbility ??= 'A spellcaster needs a spellcasting ability.';
      if (v.spellcasting?.style === 'known' && !v.spellcasting.known) ctx.errors['spellcasting.known'] ??= 'A known-spells caster needs the spells known table.';
      // Level Up offers a subclass only from `subclassLevel`: take it from the feature where it is chosen.
      const pick = (v.progression as FeatureDef[] | undefined)?.find(f => f.subclass);
      if (pick && v.subclassLevel === undefined) v.subclassLevel = pick.level;
      const taken = new Set<string>();
      fillFeatureIds(v.id, v.progression, 'progression', ctx, true, taken);
      (v.subclasses as SubclassDef[] | undefined)?.forEach((s, i) => fillFeatureIds(s.id, s.features, `subclasses.${i}.features`, ctx));
    },
  },
  subclass: {
    type: 'subclass', label: 'Subclass', plural: 'Subclasses',
    fields: [
      NAME,
      { key: 'classId', label: 'Class', kind: 'select', required: true, options: 'classes' },
      { key: 'description', label: 'Description', kind: 'longtext', maxLength: 4000 },
      { key: 'features', label: 'Features by level', kind: 'list', itemLabel: 'feature', maxItems: 60, fields: CLASS_FEATURE_FIELDS },
      BOOK,
    ],
    finalize: (v, ctx) => fillFeatureIds(v.id, v.features, 'features', ctx),
  },
  option: {
    type: 'option', label: 'Class option group', plural: 'Class options',
    fields: [
      { ...NAME, help: 'The group a feature offers a choice from (Fighting Style, Eldritch Invocation).' },
      { key: 'group', label: 'Add to an existing group', kind: 'select', optional: true, options: 'optionGroups',
        help: 'None: a new group, offered by features that choose from it. Otherwise the options join that group.' },
      { key: 'options', label: 'Options', kind: 'list', required: true, itemLabel: 'option', maxItems: 60, fields: [
        { key: 'id', label: 'Id', kind: 'text', optional: true, hidden: true },
        { key: 'name', label: 'Name', kind: 'text', required: true, maxLength: 80 },
        { key: 'description', label: 'Description', kind: 'longtext', maxLength: 4000 },
        { key: 'prereq', label: 'Prerequisite', kind: 'group', optional: true, fields: [
          { key: 'level', label: 'Class level', kind: 'number', optional: true, min: 1, max: 20 },
          { key: 'pact', label: 'Pact boon id', kind: 'text', optional: true, maxLength: 80, placeholder: 'pact-of-the-blade' },
          { key: 'spell', label: 'Spell known (id)', kind: 'text', optional: true, maxLength: 80, placeholder: 'eldritch-blast' },
          { key: 'option', label: 'Option chosen (id)', kind: 'text', optional: true, maxLength: 80, placeholder: 'thirsting-blade' },
        ] },
        { key: 'repeatable', label: 'Can be chosen more than once', kind: 'boolean', optional: true },
        { key: 'grants', label: 'Spell picks', kind: 'list', optional: true, itemLabel: 'spell pick', maxItems: 10, fields: GRANT_FIELDS },
        { key: 'skills', label: 'Skill proficiencies gained', kind: 'multiselect', optional: true, options: SKILL_OPTIONS },
        { key: 'armor', label: 'Armor proficiencies gained', kind: 'tags', optional: true, help: 'light, medium, heavy, shields' },
        { key: 'weapons', label: 'Weapon proficiencies gained', kind: 'tags', optional: true, help: 'simple, martial, or weapon names' },
        { key: 'damageType', label: 'Damage type', kind: 'select', optional: true, options: DAMAGE_TYPES },
        { key: 'listSpells', label: 'Extra spells', kind: 'multiselect', optional: true, options: 'spells',
          help: 'Single spells the class may also learn and prepare once this option is chosen.' },
        BOOK,
      ] },
      BOOK,
    ],
    finalize: (v, ctx) => {
      fillFeatureIds(v.id, v.options, 'options', ctx, false, new Set(), 'option');
      if (!v.group) return;
      if (v.group === v.id) { ctx.errors.group ??= 'Choose another group, or None.'; return; }
      // Options joining a group must not reuse an id already there (this entry's own earlier options aside).
      const target = ctx.refs?.options.find(g => g.id === v.group);
      (v.options as { id: string }[]).forEach((o, i) => {
        if (target?.options.some(x => x.id === o.id) && !o.id.startsWith(`${v.id}-`)) ctx.errors[`options.${i}.name`] ??= `${target.name} already has an option with this id.`;
      });
    },
  },
  condition: {
    type: 'condition', label: 'Condition', plural: 'Conditions',
    fields: [
      NAME,
      { key: 'short', label: 'Short label', kind: 'text', required: true, maxLength: 3, placeholder: 'BLI', help: 'Up to 3 letters, shown on token badges.' },
      { key: 'description', label: 'Description', kind: 'longtext', required: true, maxLength: 4000 },
      BOOK,
    ],
    // The badge is the only sign of a condition on the map, so two conditions must not share one.
    finalize: (v, ctx) => {
      const short = String(v.short).toLowerCase();
      const other = ctx.refs?.conditions.find(c => c.id !== v.id && c.short.toLowerCase() === short);
      if (other) ctx.errors.short ??= `${other.name} already uses ${other.short}. Choose another short label.`;
    },
  },
  weapon: {
    type: 'weapon', label: 'Weapon', plural: 'Weapons',
    fields: [
      NAME,
      { key: 'generic', label: 'Any weapon of a kind', kind: 'boolean', optional: true, help: 'A magic weapon with no single base ("any sword"): the character picks the base weapon, so the stats below stay blank.' },
      { key: 'category', label: 'Category', kind: 'select', required: true, unlessKey: 'generic', default: 'simple melee', options: opts(['simple melee', 'simple ranged', 'martial melee', 'martial ranged'], cap) },
      { key: 'damage', label: 'Damage', kind: 'text', required: true, unlessKey: 'generic', maxLength: 20, default: '1d6' },
      { key: 'damageType', label: 'Damage type', kind: 'select', required: true, unlessKey: 'generic', options: DAMAGE_TYPES, default: 'slashing' },
      { key: 'cost', label: 'Cost', kind: 'text', maxLength: 20, default: '1 gp' },
      { key: 'weight', label: 'Weight (lb)', kind: 'number', integer: false, min: 0, max: 1000, default: 1 },
      { key: 'properties', label: 'Properties', kind: 'tags', help: 'finesse, light, thrown (20/60), versatile (1d8)…' },
      { key: 'mastery', label: 'Mastery property', kind: 'select', optional: true, options: opts(WEAPON_MASTERIES, cap), help: '2024 Weapon Mastery.' },
      { ...BONUS, help: 'A magic weapon: added to attack and damage rolls.' },
      ...MAGIC_FIELDS,
      BOOK,
    ],
    finalize: magicChecks,
  },
  armor: {
    type: 'armor', label: 'Armor', plural: 'Armor',
    fields: [
      NAME,
      { key: 'generic', label: 'Any armor of a kind', kind: 'boolean', optional: true, help: 'A magic armor with no single base ("light, medium, or heavy"): the character picks the base armor, so the stats below are ignored.' },
      { key: 'type', label: 'Type', kind: 'select', required: true, default: 'light', options: opts(['light', 'medium', 'heavy', 'shield'], cap) },
      { key: 'ac', label: 'Armor class', kind: 'number', min: 0, max: 30, default: 11, help: 'A shield adds 2 whatever this says.' },
      { key: 'dexCap', label: 'DEX bonus cap', kind: 'number', nullable: true, min: 0, max: 10, help: 'Blank: the full DEX modifier.' },
      { key: 'strReq', label: 'STR requirement', kind: 'number', min: 0, max: 30, default: 0 },
      { key: 'stealthDisadv', label: 'Disadvantage on Stealth', kind: 'boolean' },
      { key: 'cost', label: 'Cost', kind: 'text', maxLength: 20, default: '10 gp' },
      { key: 'weight', label: 'Weight (lb)', kind: 'number', integer: false, min: 0, max: 1000, default: 10 },
      { ...BONUS, help: 'A magic armor or shield: added to AC.' },
      ...MAGIC_FIELDS,
      BOOK,
    ],
    finalize: magicChecks,
  },
  gear: {
    type: 'gear', label: 'Gear', plural: 'Gear',
    fields: [
      NAME,
      { key: 'cost', label: 'Cost', kind: 'text', maxLength: 20, default: '1 gp' },
      { key: 'weight', label: 'Weight (lb)', kind: 'number', integer: false, min: 0, max: 1000, default: 1 },
      ...MAGIC_FIELDS,
      BOOK,
    ],
    finalize: magicChecks,
  },
  monster: {
    type: 'monster', label: 'Monster', plural: 'Monsters',
    fields: [
      NAME,
      { key: 'portrait', label: 'Token art', kind: 'image', optional: true },
      { key: 'size', label: 'Size', kind: 'select', required: true, options: SIZES, default: 'Medium' },
      { key: 'type', label: 'Creature type', kind: 'text', required: true, maxLength: 60, default: 'beast' },
      { key: 'alignment', label: 'Alignment', kind: 'text', maxLength: 60, default: 'unaligned' },
      { key: 'cr', label: 'Challenge rating', kind: 'text', required: true, maxLength: 6, default: '1' },
      { key: 'ac', label: 'Armor class', kind: 'number', min: 0, max: 40, default: 12 },
      { key: 'acNote', label: 'Armor note', kind: 'text', maxLength: 80, placeholder: 'natural armor' },
      { key: 'hp', label: 'Hit points', kind: 'number', min: 1, max: 9999, default: 20 },
      { key: 'hpFormula', label: 'HP formula', kind: 'text', maxLength: 40, default: '4d8+4' },
      { key: 'speed', label: 'Speed', kind: 'text', maxLength: 120, default: '30 ft.' },
      { key: 'abilities', label: 'Ability scores', kind: 'group',
        fields: ABILITIES.map(a => ({ key: a, label: a.toUpperCase(), kind: 'number' as const, min: 1, max: 30, default: 10 })) },
      { key: 'senses', label: 'Senses', kind: 'text', maxLength: 200, default: 'passive Perception 10' },
      { key: 'languages', label: 'Languages', kind: 'text', maxLength: 200, default: '—' },
      { key: 'damageResistances', label: 'Damage resistances', kind: 'text', optional: true, maxLength: 300 },
      { key: 'damageImmunities', label: 'Damage immunities', kind: 'text', optional: true, maxLength: 300 },
      { key: 'damageVulnerabilities', label: 'Damage vulnerabilities', kind: 'text', optional: true, maxLength: 300 },
      { key: 'conditionImmunities', label: 'Condition immunities', kind: 'text', optional: true, maxLength: 300 },
      { key: 'traits', label: 'Traits', kind: 'list', itemLabel: 'trait', maxItems: 40, fields: [
        { key: 'name', label: 'Name', kind: 'text', required: true, maxLength: 80 },
        { key: 'desc', label: 'Description', kind: 'longtext', maxLength: 4000 },
      ] },
      { key: 'actions', label: 'Actions', kind: 'list', itemLabel: 'action', maxItems: 40, fields: [
        { key: 'name', label: 'Name', kind: 'text', required: true, maxLength: 80 },
        { key: 'kind', label: 'Kind', kind: 'select', required: true, default: 'attack', options: [{ value: 'attack', label: 'Attack' }, { value: 'other', label: 'Other' }] },
        { key: 'attackBonus', label: 'To hit', kind: 'number', optional: true, min: -10, max: 99 },
        { key: 'reach', label: 'Reach or range', kind: 'text', optional: true, maxLength: 40, placeholder: '5 ft.' },
        { key: 'damage', label: 'Damage', kind: 'text', optional: true, maxLength: 40, placeholder: '2d6+3' },
        { key: 'damageType', label: 'Damage type', kind: 'text', optional: true, maxLength: 40 },
        { key: 'desc', label: 'Description', kind: 'longtext', maxLength: 4000, help: 'Blank on an attack: written from the numbers.' },
      ] },
      BOOK,
    ],
    finalize: (v) => {
      // As the old creator did: an attack without text gets one from its numbers.
      for (const a of v.actions ?? []) {
        if (a.kind === 'attack' && !a.desc) a.desc = `Melee or ranged: +${a.attackBonus ?? 0} to hit. Hit: ${a.damage ?? ''} ${a.damageType ?? ''}.`.replace(/\s+\./, '.');
      }
    },
  },
};

const WIDE_KINDS = new Set<FieldKind>(['longtext', 'list', 'group', 'levels', 'uses', 'multiselect', 'tags']);
export const isWide = (f: FieldDef) => f.wide ?? WIDE_KINDS.has(f.kind);

// ---------- new entries ----------
export function blankValue(f: FieldDef): unknown {
  if (f.default !== undefined) return structuredClone(f.default);
  switch (f.kind) {
    case 'boolean': return f.optional ? undefined : false;
    case 'multiselect': case 'tags': case 'list': return f.optional ? undefined : [];
    case 'group': return f.optional ? undefined : f.nullable ? null : blankRecord(f.fields ?? []);
    case 'number': return f.optional || f.nullable ? undefined : '';
    case 'uses': case 'image': case 'levels': return undefined;
    default: return f.optional ? undefined : '';
  }
}
export function blankRecord(fields: FieldDef[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const v = blankValue(f);
    if (v !== undefined) out[f.key] = v;
  }
  return out;
}
export const blankContent = (type: ContentType) => blankRecord(CONTENT_SCHEMAS[type].fields);
export const blankUses = (): UsesDef => ({ max: 1, recharge: 'long' });

// ---------- validation ----------
type Rec = Record<string, unknown>;
const isObj = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const blank = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function toNumber(v: unknown): number | undefined {
  if (blank(v)) return undefined;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return Number(v.trim());
  return NaN;
}

function checkNumber(f: { min?: number; max?: number; integer?: boolean }, n: number): string | null {
  if (!Number.isFinite(n)) return 'Enter a number.';
  if (f.integer !== false && !Number.isInteger(n)) return 'Enter a whole number.';
  if (f.min !== undefined && n < f.min) return `At least ${f.min}.`;
  if (f.max !== undefined && n > f.max) return `At most ${f.max}.`;
  return null;
}

function validateFields(fields: FieldDef[], input: unknown, path: string, ctx: ValidateCtx): Rec {
  const src = isObj(input) ? input : {};
  const out: Rec = {};
  for (const f of fields) {
    const v = validateField(f, src[f.key], path ? `${path}.${f.key}` : f.key, ctx, src);
    if (v !== undefined) out[f.key] = v;
  }
  return out;
}

const lifted = (f: FieldDef, record?: Rec) => !!f.unlessKey && record?.[f.unlessKey] === true;

/** `record` is the raw record the field sits in (options that depend on a sibling field). */
function validateField(f: FieldDef, raw: unknown, p: string, ctx: ValidateCtx, record?: Rec): unknown {
  const err = (m: string) => { ctx.errors[p] ??= m; return undefined; };
  switch (f.kind) {
    case 'text': case 'longtext': case 'image': {
      if (raw !== undefined && raw !== null && typeof raw !== 'string' && typeof raw !== 'number') return err('Enter text.');
      const s = blank(raw) ? '' : String(raw);
      if (!s.trim()) return f.required && !lifted(f, record) ? err(`${f.label} is required.`) : f.nullable ? null : f.optional ? undefined : '';
      const max = f.maxLength ?? (f.kind === 'longtext' ? 8000 : 200);
      if (s.length > max) return err(`Keep it to ${max} characters.`);
      if (f.kind === 'image' && !/^\/(uploads|tokens)\/[\w./-]+$/.test(s)) return err('Upload an image file.');
      return f.kind === 'longtext' ? s : s.trim();
    }
    case 'number': {
      const n = toNumber(raw);
      if (n === undefined) return f.nullable ? null : f.optional ? undefined : err(`Enter ${lower(f.label)}.`);
      const bad = checkNumber(f, n);
      return bad ? err(bad) : n;
    }
    case 'boolean': {
      if (raw !== undefined && raw !== null && typeof raw !== 'boolean') return err('Choose yes or no.');
      return raw === true ? true : f.optional ? undefined : false;
    }
    case 'select': {
      if (blank(raw)) return f.nullable ? null : f.optional ? undefined : lifted(f, record) ? '' : err(`Choose ${lower(f.label)}.`);
      const list = fieldOptions(f, ctx.refs, record);
      if (list && !list.some(o => o.value === String(raw))) return err(`Choose ${lower(f.label)} from the list.`);
      return f.numeric ? Number(raw) : String(raw);
    }
    case 'multiselect': case 'tags': {
      if (raw !== undefined && raw !== null && !Array.isArray(raw)) return err('Expected a list.');
      const items = ((raw ?? []) as unknown[]).filter(x => !blank(x));
      if (items.some(x => typeof x !== 'string' && typeof x !== 'number')) return err('Expected a list of values.');
      const values = [...new Set(items.map(x => (f.numeric ? Number(x) : String(x).trim())))];
      if (f.kind === 'multiselect') {
        const list = fieldOptions(f, ctx.refs, record);
        const unknown = list ? values.filter(v => !list.some(o => o.value === String(v))) : [];
        if (unknown.length) return err(`Not in the list: ${unknown.join(', ')}.`);
      } else if (values.some(v => String(v).length > (f.maxLength ?? 120))) {
        return err(`Keep each entry to ${f.maxLength ?? 120} characters.`);
      }
      if (!values.length) return f.required ? err(f.kind === 'tags' ? `Add at least one ${lower(f.label)}.` : `Choose at least one.`) : f.optional ? undefined : [];
      if (f.maxItems && values.length > f.maxItems) return err(`At most ${f.maxItems}.`);
      return values;
    }
    case 'levels': {
      if (blank(raw) || (Array.isArray(raw) && raw.every(blank))) {
        if (f.required || (!f.optional && !f.nullable)) return err(`Fill in ${lower(f.label)}.`);
        return f.nullable ? null : undefined;
      }
      if (!Array.isArray(raw) || raw.length !== 20) return err('Give a value for each level, 1 to 20.');
      const out: (number | null)[] = [];
      for (let i = 0; i < 20; i++) {
        const n = toNumber(raw[i]);
        if (n === undefined) {
          if (!f.nullItems) return err(`Level ${i + 1} is blank.`);
          out.push(null);
          continue;
        }
        const bad = checkNumber(f, n);
        if (bad) return err(`Level ${i + 1}: ${lower(bad)}`);
        out.push(n);
      }
      return out;
    }
    case 'group': {
      if (raw === undefined || raw === null) return f.optional ? undefined : f.nullable ? null : validateFields(f.fields ?? [], {}, p, ctx);
      if (!isObj(raw)) return err('Expected a set of values.');
      return validateFields(f.fields ?? [], raw, p, ctx);
    }
    case 'list': {
      if (raw !== undefined && raw !== null && !Array.isArray(raw)) return err('Expected a list.');
      const items = (raw ?? []) as unknown[];
      if (!items.length) return f.required ? err(`Add at least one ${f.itemLabel ?? 'item'}.`) : f.optional ? undefined : [];
      if (f.maxItems && items.length > f.maxItems) return err(`At most ${f.maxItems} ${f.itemLabel ?? 'item'}s.`);
      return items.map((item, i) => validateFields(f.fields ?? [], item, `${p}.${i}`, ctx));
    }
    case 'uses':
      return raw === undefined || raw === null ? (f.optional ? undefined : err('Set the uses.')) : validateUses(raw, p, ctx);
  }
}

/** UsesDef: a fixed count, a table by level (blank = unlimited), or a formula; a recharge; and a marker kind. */
function validateUses(raw: unknown, p: string, ctx: ValidateCtx): UsesDef | undefined {
  const err = (sub: string, m: string) => { ctx.errors[`${p}.${sub}`] ??= m; };
  if (!isObj(raw)) { ctx.errors[p] ??= 'Expected uses.'; return undefined; }
  const before = Object.keys(ctx.errors).length;
  const out: Partial<UsesDef> = {};
  const m = raw.max;
  if (Array.isArray(m)) {
    out.max = validateField({ key: 'max', label: 'Uses by level', kind: 'levels', min: 0, max: 99, nullItems: true, required: true }, m, `${p}.max`, ctx) as (number | null)[];
  } else if (isObj(m)) {
    const f: { level?: number; ability?: Ability; add?: number; min?: number } = {};
    const num = (k: 'level' | 'add' | 'min', lo: number, hi: number) => {
      const n = toNumber(m[k]);
      if (n === undefined) return;
      const bad = checkNumber({ min: lo, max: hi }, n);
      if (bad) err(`max.${k}`, bad); else f[k] = n;
    };
    num('level', 0, 20); num('add', -10, 50); num('min', 0, 50);
    if (!blank(m.ability)) {
      if (!(ABILITIES as readonly string[]).includes(String(m.ability))) err('max.ability', 'Choose an ability.');
      else f.ability = m.ability as Ability;
    }
    if (f.level === undefined && f.ability === undefined && f.add === undefined) err('max', 'Give a level multiplier, an ability or a bonus.');
    out.max = f;
  } else {
    const n = toNumber(m);
    const bad = n === undefined ? 'Enter the number of uses.' : checkNumber({ min: 0, max: 99 }, n);
    if (bad) err('max', bad); else out.max = n;
  }
  if (raw.recharge !== 'short' && raw.recharge !== 'long') err('recharge', 'Choose short or long rest.');
  else out.recharge = raw.recharge;
  if (raw.kind !== undefined && raw.kind !== null && raw.kind !== '' && !['pips', 'pool', 'dc'].includes(String(raw.kind))) err('kind', 'Choose a marker.');
  else if (raw.kind === 'pool' || raw.kind === 'dc') out.kind = raw.kind;
  if (!blank(raw.unit)) {
    if (typeof raw.unit !== 'string' || raw.unit.length > 40) err('unit', 'Keep it to 40 characters.');
    else out.unit = raw.unit.trim();
  }
  if (out.kind === 'dc') {
    const dc = isObj(raw.dc) ? raw.dc : {};
    const base = toNumber(dc.base), step = toNumber(dc.step);
    const bb = base === undefined ? 'Enter the first DC.' : checkNumber({ min: 1, max: 40 }, base);
    const sb = step === undefined ? 'Enter the step.' : checkNumber({ min: 0, max: 20 }, step);
    if (bb) err('dc.base', bb);
    if (sb) err('dc.step', sb);
    if (!bb && !sb) out.dc = { base: base!, step: step! };
  }
  const sf = toNumber(raw.shortFrom);
  if (sf !== undefined) {
    const bad = checkNumber({ min: 1, max: 20 }, sf);
    if (bad) err('shortFrom', bad); else out.shortFrom = sf;
  }
  return Object.keys(ctx.errors).length === before ? out as UsesDef : undefined;
}

/**
 * Checks content of a type and returns it in the reference shape: values coerced (numbers from text fields),
 * text trimmed, empty optional fields left out, unknown keys dropped. `id` is the entry's id (the server assigns
 * it before validating a new entry); `refs` checks class and option group ids against what exists.
 * Errors are keyed by field path (`features.2.name`), one message each.
 */
export function validateContent<T extends ContentType>(type: T, data: unknown, opts: { id?: string; refs?: RefData | null } = {}): Validation<ContentDataMap[T]> {
  const schema = CONTENT_SCHEMAS[type];
  if (!schema) return { ok: false, errors: { '': 'Unknown content type.' } };
  const ctx: ValidateCtx = { refs: opts.refs ?? undefined, errors: {} };
  const fields = validateFields(schema.fields, data, '', ctx);
  const id = opts.id ?? (isObj(data) && typeof data.id === 'string' ? data.id : '');
  const value = { id, ...fields } as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!Object.keys(ctx.errors).length) schema.finalize?.(value, ctx);
  return Object.keys(ctx.errors).length ? { ok: false, errors: ctx.errors } : { ok: true, value: value as ContentDataMap[T] };
}

export const isContentType = (t: unknown): t is ContentType => typeof t === 'string' && (CONTENT_TYPES as readonly string[]).includes(t);

// ---------- SRD entries and merging ----------
/** The SRD (seed) entries of a type in `refs`, in their reference shape (subclasses with their `classId`).
 *  Monsters are not in RefData (they come from /api/monsters). */
export function srdContent(type: ContentType, refs: RefData): unknown[] {
  const srd = <X extends { source?: string }>(xs: X[]) => xs.filter(x => x.source !== 'homebrew');
  switch (type) {
    case 'spell': return srd(refs.spells);
    case 'feat': return srd(refs.feats);
    case 'race': return srd(refs.races);
    case 'background': return srd(refs.backgrounds);
    case 'class': return srd(refs.classes);
    case 'subclass': return srd(refs.classes).flatMap(c => srd(c.subclasses ?? []).map(s => ({ ...s, classId: c.id })));
    // Homebrew options added to an SRD group are left out of it.
    case 'option': return srd(refs.options).map(g => ({ ...g, options: srd(g.options) }));
    case 'condition': return srd(refs.conditions);
    case 'weapon': return srd(refs.equipment.weapons);
    case 'armor': return srd(refs.equipment.armor);
    case 'gear': return srd(refs.equipment.gear);
    case 'monster': return [];
  }
}

/**
 * The reference data with a campaign's homebrew added, each entry marked `source: 'homebrew'`. Homebrew ids never
 * match SRD ids, so entries are appended. A subclass joins its class (SRD or homebrew; an SRD class's `-2024` twin
 * too); one whose class is gone is left out. An option entry with a `group` adds its options (each marked homebrew)
 * to that group, skipping ids the group already has; without one it is a group of its own. `base` is not changed. Monsters are served by
 * /api/monsters, not here.
 */
export function mergeHomebrew(base: RefData, entries: ContentEntry[]): RefData {
  const of = <T extends ContentType>(t: T) => entries.filter((e): e is ContentEntry<T> => e.type === t).map(e => ({ ...e.data, id: e.id, source: 'homebrew' as const }));
  const classes = [...base.classes, ...of('class').map(c => ({ ...c, subclasses: [] }))];
  for (const s of of('subclass')) {
    const i = classes.findIndex(c => c.id === s.classId);
    if (i < 0) continue;
    const { classId: _parent, ...sub } = s as HomebrewSubclass; // eslint-disable-line @typescript-eslint/no-unused-vars
    classes[i] = { ...classes[i], subclasses: [...(classes[i].subclasses ?? []), sub] };
    // A subclass of an SRD class is also offered on its `-2024` twin, so 2024 tables (which show only the twin) can
    // pick it and derivation (full refs) finds it there. Stored data keeps the SRD classId.
    const t = classes[i].book || classes[i].source === 'homebrew' ? -1 : classes.findIndex(c => c.id === s.classId + TWIN_SUFFIX);
    if (t >= 0 && !classes[t].subclasses?.some(x => x.id === sub.id || x.name.toLowerCase() === sub.name.toLowerCase())) {
      classes[t] = { ...classes[t], subclasses: [...(classes[t].subclasses ?? []), sub] };
    }
  }
  const optionEntries = of('option');
  const options: OptionGroupDef[] = [...base.options, ...optionEntries.filter(g => !g.group).map(({ group: _g, ...g }) => g)]; // eslint-disable-line @typescript-eslint/no-unused-vars
  for (const g of optionEntries) {
    const i = g.group ? options.findIndex(x => x.id === g.group) : -1;
    if (i < 0) continue;
    const added = g.options.filter(o => !options[i].options.some(x => x.id === o.id)).map(o => ({ ...o, source: 'homebrew' as const }));
    options[i] = { ...options[i], options: [...options[i].options, ...added] };
  }
  return {
    ...base,
    classes,
    races: [...base.races, ...of('race')],
    backgrounds: [...base.backgrounds, ...of('background')],
    spells: [...base.spells, ...of('spell')],
    feats: [...base.feats, ...of('feat')],
    options,
    conditions: [...base.conditions, ...of('condition')],
    equipment: {
      weapons: [...base.equipment.weapons, ...of('weapon')],
      armor: [...base.equipment.armor, ...of('armor')],
      gear: [...base.equipment.gear, ...of('gear')],
    },
  };
}

/** A new homebrew id: the prefix, then 8 random hex characters. */
export function newHomebrewId(): string {
  const bytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(bytes);
  return HOMEBREW_PREFIX + [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
}
