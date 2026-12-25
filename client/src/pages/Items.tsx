// Item compendium (SRD, sourcebooks and the campaign's homebrew): weapons, armor and gear in one list (magic items are
// the ones with a rarity), filtered by category, rarity, source and name; the chosen item's details sit beside the list (as the spell page).
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, SearchX, Sword } from '../ui/icons';
import { useStore } from '../lib/store';
import { useRuleset, useRulesetRefs } from '../lib/ruleset';
import { api } from '../lib/api';
import { useWiderThan } from '../lib/useWiderThan';
import { bookAbbr, bookFilterOptions, matchesBook } from '../../../shared/sources';
import { MAGIC_ITEM_RARITIES, type ArmorDef, type GearDef, type RefData, type WeaponDef } from '../../../shared/types';
import { Avatar, Button, Card, Catalogue, Chip, Column, Dialog, EmptyState, Grid, ListItem, Page, PageHeader, PageBody, Row, SearchInput, Dropdown, CATALOGUE_SPLIT_PX, P, Caption } from '../ui';
import { armorClass, attunementText, cap, ItemDetail, itemTypeLine } from '../components/Listings';

// Two cards across once each can be 216px wide; one below that (as the bestiary and spells).
const CARD_TRACKS = 'repeat(auto-fill, minmax(min(100%, 13.5rem), 1fr))';

type Item =
  | { kind: 'weapon'; def: WeaponDef }
  | { kind: 'armor'; def: ArmorDef }
  | { kind: 'gear'; def: GearDef };
type Kind = Item['kind'];

const KINDS: { value: Kind; label: string; initial: string }[] = [
  { value: 'weapon', label: 'Weapons', initial: 'W' },
  { value: 'armor', label: 'Armor', initial: 'A' },
  { value: 'gear', label: 'Adventuring gear', initial: 'G' },
];
const INITIAL = Object.fromEntries(KINDS.map(k => [k.value, k.initial])) as Record<Kind, string>;

// Ids are unique within a type only, so the key carries the kind.
const keyOf = (i: Item) => `${i.kind}:${i.def.id}`;

function allItems(refs: RefData): Item[] {
  return [
    ...refs.equipment.weapons.map(def => ({ kind: 'weapon' as const, def })),
    ...refs.equipment.armor.map(def => ({ kind: 'armor' as const, def })),
    ...refs.equipment.gear.map(def => ({ kind: 'gear' as const, def })),
  ];
}

/** The card's second line: what matters at a glance for each kind. */
function summary(i: Item): string {
  switch (i.kind) {
    case 'weapon': return i.def.generic ? attunementText(i.def) && cap(attunementText(i.def)) : `${i.def.damage} ${i.def.damageType}${i.def.bonus ? ` (+${i.def.bonus})` : ''}`;
    case 'armor': return i.def.generic ? (i.def.bonus ? `+${i.def.bonus} AC` : '') : `AC ${armorClass(i.def)}`;
    case 'gear': return i.def.rarity ? cap(attunementText(i.def)) : [i.def.cost, i.def.weight ? `${i.def.weight} lb.` : ''].filter(Boolean).join(' · ');
  }
}

export default function Items() {
  const { campaignId } = useParams();
  const cid = Number(campaignId);
  // The ruleset's view (plus homebrew): the list and Source options show only what the table uses.
  const refs = useRulesetRefs();
  const ruleset = useRuleset();
  const setRefs = useStore(s => s.setRefs);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [rarity, setRarity] = useState('');
  const [book, setBook] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [pageRef, wide] = useWiderThan(CATALOGUE_SPLIT_PX);
  const [sheetOpen, setSheetOpen] = useState(false);
  useEffect(() => { if (wide) setSheetOpen(false); }, [wide]);

  // The session loads the reference data; this only reports a failure and offers a retry.
  const load = async () => {
    setRetrying(true);
    try { setRefs(await api.refs(cid), cid); setError(false); } catch { setError(true); } finally { setRetrying(false); }
  };
  useEffect(() => { if (!refs) void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const items = useMemo(() => (refs ? allItems(refs) : []), [refs]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    // A rarity applies only to magic items, so choosing one narrows the list to them; 'none' keeps the mundane ones.
    return items
      .filter(i => (!kind || i.kind === kind) && (!rarity || (rarity === 'none' ? !i.def.rarity : i.def.rarity === rarity))
        && matchesBook(i.def, book) && (!needle || i.def.name.toLowerCase().includes(needle)))
      .sort((a, b) => a.def.name.localeCompare(b.def.name));
  }, [items, q, kind, rarity, book]);
  const bookOptions = useMemo(() => bookFilterOptions(items.map(i => i.def)), [items]);

  const filtered = Boolean(q.trim() || kind || rarity || book);
  const clearFilters = () => { setQ(''); setKind(''); setRarity(''); setBook(''); };
  const selected = useMemo(() => list.find(i => keyOf(i) === sel) ?? (wide ? list[0] : undefined) ?? null, [list, sel, wide]);
  const pick = (key: string) => { setSel(key); if (!wide) setSheetOpen(true); };

  const detail = selected && <ItemDetail item={selected} showMastery={ruleset === '2024'} />;

  return (
    <Page>
      <PageHeader title="Items" />

      <PageBody ref={pageRef}>
        <Catalogue pane={wide && detail} search={<>
            <SearchInput placeholder="Search by name" value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ('')} />
            <Dropdown label="Category" value={kind} onChange={setKind}
              options={[{ value: '', label: 'Any category' }, ...KINDS.map(k => ({ value: k.value, label: k.label }))]} />
            <Dropdown label="Rarity" value={rarity} onChange={setRarity}
              options={[{ value: '', label: 'Any rarity' }, { value: 'none', label: 'Not magic' }, ...MAGIC_ITEM_RARITIES.map(r => ({ value: r, label: cap(r) }))]} />
            <Dropdown label="Book" value={book} onChange={setBook}
              options={bookOptions} />
          </>}>
            {!refs && error ? (
              <EmptyState icon={<AlertTriangle size="lg" />} title="Couldn't load the items">
                <Column gap="md" align="center">
                  <span>Check that the server is running, then try again.</span>
                  <Button onClick={() => void load()} disabled={retrying}>{retrying ? 'Retrying…' : 'Retry'}</Button>
                </Column>
              </EmptyState>
            ) : !refs ? (
              <P tone="muted">Loading the items…</P>
            ) : list.length === 0 ? (
              filtered ? (
                <EmptyState icon={<SearchX size="lg" />} title={q.trim() ? `No items match “${q.trim()}”` : 'No items match these filters'}>
                  <Button onClick={clearFilters}>Clear filters</Button>
                </EmptyState>
              ) : (
                <EmptyState icon={<Sword size="lg" />} title="No items yet">The reference data has no items.</EmptyState>
              )
            ) : (
              <>
                <Caption>{list.length} {list.length === 1 ? 'item' : 'items'}</Caption>
                <Grid as="ul" columns={CARD_TRACKS} gap="sm">
                  {list.map(i => {
                    const key = keyOf(i);
                    const line = summary(i);
                    return (
                      <ListItem key={key}>
                        <Card as="button" column className="h-full" selected={selected !== null && keyOf(selected) === key} aria-current={selected !== null && keyOf(selected) === key}
                          onClick={() => pick(key)}>
                          <Row as="span" gap="md">
                            <Avatar fallback={INITIAL[i.kind]} />
                            <Column as="span" grow gap="none">
                              <Row as="span" wrap gap="sm" align="start">
                                <P as="span" tone="parch" className="block flex-1 min-w-min">{i.def.name}</P>
                                {i.def.source === 'homebrew' ? <Chip tone="gold">homebrew</Chip>
                                  : i.def.book ? <Chip tone="muted" className="normal-nums">{bookAbbr(i.def.book)}</Chip> : null}
                              </Row>
                              <Caption as="span" className="block">{itemTypeLine(i)}</Caption>
                              {line && <Caption as="span" tone="soft" className="block">{line}</Caption>}
                            </Column>
                          </Row>
                        </Card>
                      </ListItem>
                    );
                  })}
                </Grid>
              </>
            )}
        </Catalogue>
      </PageBody>

      {!wide && sheetOpen && detail && (
        <Dialog title="Item details" onClose={() => setSheetOpen(false)}>{detail}</Dialog>
      )}
    </Page>
  );
}
