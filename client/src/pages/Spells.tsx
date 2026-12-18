// Spell compendium (SRD, sourcebooks and the campaign's homebrew): filter by class, level, source and name; the
// chosen spell's full text sits beside the list. A class filter shows one of each SRD / 2024 twin (classSpells);
// without one both show, told apart by their book badge.
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, ScrollText, SearchX } from '../ui/icons';
import { useStore } from '../lib/store';
import { useRuleset, useRulesetRefs } from '../lib/ruleset';
import { api } from '../lib/api';
import { useWiderThan } from '../lib/useWiderThan';
import { ordinal } from '../../../shared/rules';
import { classSpells, spellListId } from '../../../shared/character';
import { bookAbbr, bookFilterOptions, matchesBook } from '../../../shared/sources';
import type { ClassDef, SpellDef } from '../../../shared/types';
import { Avatar, Button, Card, Catalogue, Chip, Column, Dialog, EmptyState, Grid, Heading, KeyValueList, ListItem, Page, PageHeader, PageBody, Row, SearchInput, Dropdown, Text, TWO_COLUMN_SPLIT_PX } from '../ui';

// Two cards across once each can be 216px wide; one below that (as the bestiary).
const CARD_TRACKS = 'repeat(auto-fill, minmax(min(100%, 13.5rem), 1fr))';
const LEVELS = Array.from({ length: 10 }, (_, i) => i);

const levelLabel = (n: number) => (n === 0 ? 'Cantrip' : `Level ${n}`);
/** "Evocation cantrip" or "3rd-level evocation". */
const typeLine = (s: SpellDef) => (s.level === 0 ? `${s.school} cantrip` : `${ordinal(s.level)}-level ${s.school.toLowerCase()}`);

export default function Spells() {
  const { campaignId } = useParams();
  const cid = Number(campaignId);
  // The ruleset's view (plus homebrew): the list, class filter and Source options show only what the table uses.
  const refs = useRulesetRefs();
  const ruleset = useRuleset();
  const setRefs = useStore(s => s.setRefs);
  const [q, setQ] = useState('');
  const [cls, setCls] = useState('');
  const [level, setLevel] = useState('');
  const [book, setBook] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [pageRef, wide] = useWiderThan(TWO_COLUMN_SPLIT_PX);
  const [sheetOpen, setSheetOpen] = useState(false);
  useEffect(() => { if (wide) setSheetOpen(false); }, [wide]);

  // The session loads the reference data; this only reports a failure and offers a retry.
  const load = async () => {
    setRetrying(true);
    try { setRefs(await api.refs(cid), cid); setError(false); } catch { setError(true); } finally { setRetrying(false); }
  };
  useEffect(() => { if (!refs) void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const casters = useMemo<ClassDef[]>(() => {
    if (!refs) return [];
    const used = new Set(refs.spells.flatMap(s => s.classes));
    return refs.classes.filter(c => used.has(c.id) || used.has(spellListId(c))).sort((a, b) => a.name.localeCompare(b.name));
  }, [refs]);
  const className = useMemo(() => new Map(refs?.classes.map(c => [c.id, c.name]) ?? []), [refs]);

  const clsDef = useMemo(() => (cls ? refs?.classes.find(c => c.id === cls) : undefined), [refs, cls]);
  const list = useMemo(() => {
    if (!refs) return [];
    const needle = q.trim().toLowerCase();
    return (clsDef ? classSpells(refs.spells, clsDef, undefined, ruleset) : refs.spells)
      .filter(s => (!level || s.level === Number(level)) && matchesBook(s, book) && (!needle || s.name.toLowerCase().includes(needle)))
      .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  }, [refs, ruleset, q, clsDef, level, book]);
  const bookOptions = useMemo(() => bookFilterOptions(refs?.spells ?? []), [refs]);

  const filtered = Boolean(q.trim() || cls || level || book);
  const clearFilters = () => { setQ(''); setCls(''); setLevel(''); setBook(''); };
  const selected = useMemo(() => list.find(s => s.id === sel) ?? (wide ? list[0] : undefined) ?? null, [list, sel, wide]);
  const pick = (id: string) => { setSel(id); if (!wide) setSheetOpen(true); };

  const detail = selected && <SpellDetail s={selected} classNames={selected.classes.map(c => className.get(c) ?? c)} />;

  return (
    <Page>
      <PageHeader title="Spells" />

      <PageBody ref={pageRef}>
        <Catalogue aria-label="Spell list" paneLabel="Spell details" pane={wide && detail} search={<>
            <SearchInput placeholder="Search by name" value={q} onChange={e => setQ(e.target.value)} aria-label="Search spells" onClear={() => setQ('')} />
            <Dropdown value={cls} onChange={setCls} aria-label="Class"
              options={[{ value: '', label: 'Any class' }, ...casters.map(c => ({ value: c.id, label: c.name }))]} />
            <Dropdown value={level} onChange={setLevel} aria-label="Spell level"
              options={[{ value: '', label: 'Any level' }, ...LEVELS.map(n => ({ value: String(n), label: levelLabel(n) }))]} />
            <Dropdown value={book} onChange={setBook} aria-label="Source"
              options={bookOptions} />
          </>}>
            {!refs && error ? (
              <EmptyState icon={<AlertTriangle size="lg" />} title="Couldn't load the spells">
                <Column gap="md" align="center">
                  <span>Check that the server is running, then try again.</span>
                  <Button onClick={() => void load()} disabled={retrying}>{retrying ? 'Retrying…' : 'Retry'}</Button>
                </Column>
              </EmptyState>
            ) : !refs ? (
              <Text size="sm" tone="muted" role="status">Loading the spells…</Text>
            ) : list.length === 0 ? (
              filtered ? (
                <EmptyState icon={<SearchX size="lg" />} title={q.trim() ? `No spells match “${q.trim()}”` : 'No spells match these filters'}>
                  <Button onClick={clearFilters}>Clear filters</Button>
                </EmptyState>
              ) : (
                <EmptyState icon={<ScrollText size="lg" />} title="No spells yet">The reference data has no spells.</EmptyState>
              )
            ) : (
              <>
                <Text size="xs" tone="muted" role="status">{list.length} {list.length === 1 ? 'spell' : 'spells'}</Text>
                <Grid as="ul" tracks={CARD_TRACKS} gap="sm">
                  {list.map(s => {
                    const active = selected?.id === s.id;
                    return (
                      <ListItem key={s.id}>
                        <Card as="button" selected={active}
                          onClick={() => pick(s.id)} aria-pressed={active}>
                          <Row as="span" gap="md">
                            <Avatar initial={s.level === 0 ? 'C' : String(s.level)} />
                            <Column as="span" grow gap="none">
                              <Row as="span" gap="sm" align="start" justify="space-between">
                                <Text as="span" block tone="parch" leading="snug">{s.name}</Text>
                                {s.source === 'homebrew' ? <Chip tone="gold">homebrew</Chip>
                                  : s.book ? <Chip tone="muted">{bookAbbr(s.book)}</Chip> : null}
                              </Row>
                              <Text as="span" block size="xs" tone="muted">{typeLine(s)}</Text>
                              {(s.ritual || s.concentration) && (
                                <Text as="span" block size="tiny" tone="soft">{[s.concentration && 'Concentration', s.ritual && 'Ritual'].filter(Boolean).join(' · ')}</Text>
                              )}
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
        <Dialog title="Spell details" onClose={() => setSheetOpen(false)}>{detail}</Dialog>
      )}
    </Page>
  );
}

function SpellDetail({ s, classNames }: { s: SpellDef; classNames: string[] }) {
  const facts: [string, string][] = [
    ['Casting time', s.ritual ? `${s.castingTime} (ritual)` : s.castingTime],
    ['Range', s.range],
    ['Components', s.components],
    ['Duration', s.concentration ? `Concentration, ${s.duration[0].toLowerCase()}${s.duration.slice(1)}` : s.duration],
    ['Classes', classNames.join(', ') || '—'],
    ['Source', s.source === 'homebrew' ? 'Homebrew' : bookAbbr(s.book)],
  ];
  // The seed has no separate higher-level text; scaling is written into the description.
  const higher = (s as SpellDef & { higherLevels?: string }).higherLevels;
  return (
    <Card as="article" column gap="lg">
      <Column gap="xs">
        <Heading level={2} size="xl">{s.name}</Heading>
        <Text size="sm" tone="muted" leading="snug">{typeLine(s)}</Text>
        {(s.ritual || s.concentration || s.source === 'homebrew') && (
          <Row gap="sm" wrap>
            {s.source === 'homebrew' && <Chip tone="gold">Homebrew</Chip>}
            {s.concentration && <Chip tone="gold">Concentration</Chip>}
            {s.ritual && <Chip tone="gold">Ritual</Chip>}
          </Row>
        )}
      </Column>
      <KeyValueList items={facts} />
      <Text size="sm" tone="soft" leading="relaxed">{s.description}</Text>
      {higher && (
        <Text size="sm" tone="soft" leading="relaxed"><Text as="span" font="display" tone="gold">At higher levels.</Text> {higher}</Text>
      )}
    </Card>
  );
}
