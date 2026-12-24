// Spell compendium (SRD, sourcebooks and the campaign's homebrew): filter by class, level, source and name; the
// chosen spell's full text sits beside the list. A class filter shows one of each SRD / 2024 twin (classSpells);
// without one both show, told apart by their book badge.
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, BookOpen, SearchX } from '../ui/icons';
import { useStore } from '../lib/store';
import { useRuleset, useRulesetRefs } from '../lib/ruleset';
import { api } from '../lib/api';
import { useWiderThan } from '../lib/useWiderThan';
import { ordinal } from '../../../shared/rules';
import { classBrowseFilter, classSpells, onClassList } from '../../../shared/character';
import { bookAbbr, bookFilterOptions, matchesBook } from '../../../shared/sources';
import type { ClassDef, SpellDef } from '../../../shared/types';
import { Avatar, Button, Card, Catalogue, Chip, Column, Dialog, EmptyState, Grid, KeyValueList, type KeyValue, ListItem, Page, PageHeader, PageBody, Row, SearchInput, Dropdown, CATALOGUE_SPLIT_PX, P, Caption } from '../ui';
import { StatBlockEntry, StatBlockFrame, StatBlockRule, StatBlockSource, StatBlockTitle, StatBlockTypeLine } from '../components/StatBlock';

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
  const [pageRef, wide] = useWiderThan(CATALOGUE_SPLIT_PX);
  const [sheetOpen, setSheetOpen] = useState(false);
  useEffect(() => { if (wide) setSheetOpen(false); }, [wide]);

  // The session loads the reference data; this only reports a failure and offers a retry.
  const load = async () => {
    setRetrying(true);
    try { setRefs(await api.refs(cid), cid); setError(false); } catch { setError(true); } finally { setRetrying(false); }
  };
  useEffect(() => { if (!refs) void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Each class's spells: its list plus those its features and options name (Evolutionist tags no spell itself).
  const onList = useMemo(() => new Map(refs?.classes.map(c => [c.id, classBrowseFilter(c, refs.options)]) ?? []), [refs]);
  const casters = useMemo<ClassDef[]>(() => {
    if (!refs) return [];
    return refs.classes.filter(c => refs.spells.some(onList.get(c.id)!)).sort((a, b) => a.name.localeCompare(b.name));
  }, [refs, onList]);
  const className = useMemo(() => new Map(refs?.classes.map(c => [c.id, c.name]) ?? []), [refs]);

  const clsDef = useMemo(() => (cls ? refs?.classes.find(c => c.id === cls) : undefined), [refs, cls]);
  const list = useMemo(() => {
    if (!refs) return [];
    const needle = q.trim().toLowerCase();
    return (clsDef ? classSpells(refs.spells, clsDef, onList.get(clsDef.id), ruleset) : refs.spells)
      .filter(s => (!level || s.level === Number(level)) && matchesBook(s, book) && (!needle || s.name.toLowerCase().includes(needle)))
      .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  }, [refs, onList, ruleset, q, clsDef, level, book]);
  const bookOptions = useMemo(() => bookFilterOptions(refs?.spells ?? []), [refs]);

  const filtered = Boolean(q.trim() || cls || level || book);
  const clearFilters = () => { setQ(''); setCls(''); setLevel(''); setBook(''); };
  const selected = useMemo(() => list.find(s => s.id === sel) ?? (wide ? list[0] : undefined) ?? null, [list, sel, wide]);
  const pick = (id: string) => { setSel(id); if (!wide) setSheetOpen(true); };

  // The lists that tag the spell, then classes that reach it only through a feature or option (Evolutionist).
  const detailClasses = useMemo(() => !selected || !refs ? [] : [
    ...selected.classes.map(c => className.get(c) ?? c),
    ...refs.classes.filter(c => !onClassList(selected, c) && onList.get(c.id)?.(selected)).map(c => c.name),
  ], [selected, refs, className, onList]);
  const detail = selected && <SpellDetail s={selected} classNames={detailClasses} />;

  return (
    <Page>
      <PageHeader title="Spells" />

      <PageBody ref={pageRef}>
        <Catalogue pane={wide && detail} search={<>
            <SearchInput placeholder="Search by name" value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ('')} />
            <Dropdown label="Class" value={cls} onChange={setCls}
              options={[{ value: '', label: 'Any class' }, ...casters.map(c => ({ value: c.id, label: c.name }))]} />
            <Dropdown label="Level" value={level} onChange={setLevel}
              options={[{ value: '', label: 'Any level' }, ...LEVELS.map(n => ({ value: String(n), label: levelLabel(n) }))]} />
            <Dropdown label="Book" value={book} onChange={setBook}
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
              <P tone="muted">Loading the spells…</P>
            ) : list.length === 0 ? (
              filtered ? (
                <EmptyState icon={<SearchX size="lg" />} title={q.trim() ? `No spells match “${q.trim()}”` : 'No spells match these filters'}>
                  <Button onClick={clearFilters}>Clear filters</Button>
                </EmptyState>
              ) : (
                <EmptyState icon={<BookOpen size="lg" />} title="No spells yet">The reference data has no spells.</EmptyState>
              )
            ) : (
              <>
                <Caption>{list.length} {list.length === 1 ? 'spell' : 'spells'}</Caption>
                <Grid as="ul" columns={CARD_TRACKS} gap="sm">
                  {list.map(s => {
                    const active = selected?.id === s.id;
                    return (
                      <ListItem key={s.id}>
                        <Card as="button" selected={active} aria-current={active}
                          onClick={() => pick(s.id)}>
                          <Row as="span" gap="md">
                            <Avatar fallback={s.level === 0 ? 'C' : String(s.level)} />
                            <Column as="span" grow gap="none">
                              <Row as="span" wrap gap="sm" align="start">
                                <P as="span" tone="parch" className="block flex-1 min-w-min">{s.name}</P>
                                {s.source === 'homebrew' ? <Chip tone="gold">homebrew</Chip>
                                  : s.book ? <Chip tone="muted" className="normal-nums">{bookAbbr(s.book)}</Chip> : null}
                              </Row>
                              <Caption as="span" className="block">{typeLine(s)}</Caption>
                              {(s.ritual || s.concentration) && (
                                <Caption as="span" tone="soft" className="block">{[s.concentration && 'Concentration', s.ritual && 'Ritual'].filter(Boolean).join(' · ')}</Caption>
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

// Laid out as the bestiary's parchment stat block: header, facts, then the text.
function SpellDetail({ s, classNames }: { s: SpellDef; classNames: string[] }) {
  const casting: KeyValue[] = [
    ['Casting Time', s.ritual ? `${s.castingTime} (ritual)` : s.castingTime],
    ['Range', s.range],
    ['Components', s.components],
    ['Duration', s.concentration ? `Concentration, ${s.duration[0].toLowerCase()}${s.duration.slice(1)}` : s.duration],
  ];
  // The seed has no separate higher-level text; scaling is written into the description.
  const higher = (s as SpellDef & { higherLevels?: string }).higherLevels;
  return (
    <StatBlockFrame label={s.name}>
      <StatBlockTitle>{s.name}</StatBlockTitle>
      <StatBlockTypeLine>{typeLine(s)}</StatBlockTypeLine>
      {/* No book means SRD 5.1 (bookAbbr), which the monster block leaves unsaid but the spell list always cited. */}
      <StatBlockSource book={s.book} label={s.source === 'homebrew' ? 'Homebrew' : s.book ? undefined : bookAbbr(s.book)} />
      <StatBlockRule />
      <KeyValueList items={casting} />
      <StatBlockRule />
      <KeyValueList items={[['Classes', classNames.join(', ') || '—']]} />
      <StatBlockRule />
      <StatBlockEntry desc={s.description} />
      {higher && <StatBlockEntry name="At Higher Levels" desc={higher} />}
    </StatBlockFrame>
  );
}
