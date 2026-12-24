// Roster: every character in the campaign. A click anywhere on a card opens the sheet.
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AppWindow, EllipsisVertical, Heart, Plus, ScrollText, Shield, Trash2 } from '../ui/icons';
import { popOutSheet } from '../lib/windows';
import { useStore } from '../lib/store';
import { useDeriveRefs } from '../lib/ruleset';
import { live } from '../lib/socket';
import { Avatar, Button, Card, EmptyState, Grid, ListItem, Page, PageHeader, PageBody, Popover, Row, Column, confirmDialog, H3, Caption, Label } from '../ui';
import { deriveCharacter, levelClasses } from '../../../shared/character';
import type { CharacterRecord } from '../../../shared/types';

// The name's link covers its whole card, and its focus ring goes around the card. Not a button card: the card holds its
// menu button, which sits above the link (`relative`).
const CARD_LINK = 'after:absolute after:-inset-px after:rounded-[var(--radius-soft)] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-gold';

export default function Characters() {
  const { campaignId } = useParams();
  const cid = Number(campaignId);
  const identity = useStore(s => s.identity)!;
  const characters = useStore(s => s.characters);
  const refs = useDeriveRefs(); // full refs stamped with the ruleset: derived values match the sheet (R2)
  const gm = identity.role === 'gm';
  const navigate = useNavigate();

  return (
    <Page>
      <PageHeader title="Characters" actions={
        <Button variant="primary" onClick={() => navigate(`/c/${cid}/characters/new`)}><Plus size="md" /> New character</Button>
      } />
      <PageBody>
        {characters.length === 0 && (
          <EmptyState icon={<ScrollText size="lg" />} title="No characters yet">Build the first one with the step-by-step creator.</EmptyState>
        )}
        <Grid as="ul" columns={{ xs: 1, sm: 2, xl: 3 }} gap="lg">
          {characters.map(rec => {
            const d = refs ? deriveCharacter(rec.data, refs) : null;
            const mine = identity.characterId === rec.id || rec.owner === identity.name;
            return (
              <ListItem key={rec.id}>
                <Card as="article" interactive column gap="md" enter className="relative h-full">
                  <Row align="start" gap="md">
                    <Avatar size="lg" src={rec.data.portrait} fallback={(rec.data.name || '?')[0]} />
                    <Column grow gap="none">
                      <H3 as="h2" className="truncate"><Link to={`/c/${cid}/characters/${rec.id}`} className={CARD_LINK}>{rec.data.name || 'Unnamed'}</Link></H3>
                      <Caption className="truncate capitalize">{rec.data.race} {[...new Set(levelClasses(rec.data))].join(' / ')} · level {rec.data.level}</Caption>
                      <Caption className="mt-1">Played by {rec.owner}</Caption>
                    </Column>
                    <CardMenu cid={cid} rec={rec} canDelete={gm || mine} />
                  </Row>
                  <Grid columns={3} gap="sm">
                    <Stat label="HP" value={d ? `${d.maxHp}` : '-'} icon={<Heart size="sm" />} />
                    <Stat label="AC" value={d ? `${d.ac}` : '-'} icon={<Shield size="sm" />} />
                    <Stat label="Init" value={d ? (d.initiative >= 0 ? `+${d.initiative}` : `${d.initiative}`) : '-'} />
                  </Grid>
                </Card>
              </ListItem>
            );
          })}
        </Grid>
      </PageBody>
    </Page>
  );
}

function CardMenu({ cid, rec, canDelete }: { cid: number; rec: CharacterRecord; canDelete: boolean }) {
  const showToast = useStore(s => s.showToast);
  /** The menu button while its menu is open. */
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const label = `Actions for ${rec.data.name || 'Unnamed'}`;
  // Focus goes back to the button first, so a dialog the action opens returns it there.
  const act = (fn: () => void) => () => { anchor?.focus(); setAnchor(null); fn(); };

  const remove = async () => {
    const ok = await confirmDialog({
      title: `Delete ${rec.data.name || 'this character'}?`,
      message: 'Their tokens stay on the map.',
      confirmLabel: 'Delete character', tone: 'danger',
    });
    if (!ok) return;
    try {
      await live.deleteCharacter(rec.id);
      const { characters, setCharacters } = useStore.getState();
      setCharacters(characters.filter(c => c.id !== rec.id));
    } catch (e) {
      showToast((e as Error).message, 'error');
    }
  };

  return (
    <>
      <Button variant="ghost" size="sm" icon className="relative min-h-0 shrink-0" aria-label={label} aria-haspopup="dialog" aria-expanded={!!anchor}
        onClick={e => setAnchor(anchor ? null : e.currentTarget)}><EllipsisVertical size="md" /></Button>
      {anchor && (
        <Popover anchor={anchor} label={label} width="sm" backdrop onClose={() => setAnchor(null)}>
          <Column gap="xs">
            <Button size="sm" block onClick={act(() => popOutSheet(cid, rec.id))}><AppWindow size="sm" /> Pop out</Button>
            {canDelete && <Button variant="danger" size="sm" block onClick={act(() => void remove())}><Trash2 size="sm" /> Delete</Button>}
          </Column>
        </Popover>
      )}
    </>
  );
}

function Stat({ label, value, icon }: { label: string; value: string; icon?: ReactNode }) {
  return (
    <Card surface="inset" className="text-center">
      <Row justify="center" gap="xs">{icon}<Label as="span">{label}</Label></Row>
      <H3 as="p" numeric>{value}</H3>
    </Card>
  );
}
