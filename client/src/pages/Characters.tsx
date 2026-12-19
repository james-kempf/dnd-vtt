// Roster: every character in the campaign. Cards drag onto the map (GM) and open the sheet.
import type { ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AppWindow, Heart, Plus, PanelRight, ScrollText, Shield, Trash2, GripVertical, Map as MapIcon } from '../ui/icons';
import { popOutSheet } from '../lib/windows';
import { useStore } from '../lib/store';
import { useDeriveRefs } from '../lib/ruleset';
import { live } from '../lib/socket';
import { Avatar, Button, Card, Chip, EmptyState, Grid, Heading, Icon, Label, LinkButton, ListItem, Page, PageHeader, PageBody, Row, Column, Text, confirmDialog } from '../ui';
import { deriveCharacter } from '../../../shared/character';
import { characterDrop, DRAG_TYPE } from '../lib/rules-ui';
import type { CharacterRecord } from '../../../shared/types';

export default function Characters() {
  const { campaignId } = useParams();
  const cid = Number(campaignId);
  const identity = useStore(s => s.identity)!;
  const characters = useStore(s => s.characters);
  const refs = useDeriveRefs(); // full refs stamped with the ruleset: derived values match the sheet (R2)
  const scene = useStore(s => s.scene);
  const gm = identity.role === 'gm';
  const navigate = useNavigate();
  const showToast = useStore(s => s.showToast);
  const setCharacters = useStore(s => s.setCharacters);
  const openSheetInDock = useStore(s => s.openSheetInDock);

  const placeOnMap = (rec: CharacterRecord) => {
    if (!scene) return showToast('Open a scene on the Table first.', 'error');
    const d = characterDrop(rec, refs);
    live.upsertToken(scene.id, {
      id: '', kind: 'pc', name: d.name, x: scene.mapWidth / 2 - 35, y: scene.mapHeight / 2 - 35, size: 1,
      faction: 'ally', hp: d.hp, maxHp: d.maxHp, conditions: [], portrait: d.portrait, refId: d.refId, hidden: false, layer: 'token',
    });
    showToast(`${d.name} placed on the map.`);
  };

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
            const drop = characterDrop(rec, refs);
            return (
              <ListItem key={rec.id}>
                <Card as="article" interactive height="full" column gap="md" enter
                  draggable={gm}
                  onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(drop)); e.dataTransfer.effectAllowed = 'copy'; }}>
                  <Row align="start" gap="md">
                    <Avatar as="div" size="lg" tone="gold" src={rec.data.portrait} initial={(rec.data.name || '?')[0]} />
                    <Column grow gap="none">
                      <Heading level={2} size="lg" truncate>{rec.data.name || 'Unnamed'}</Heading>
                      <Text size="xs" tone="muted" truncate capitalize>{rec.data.race} {rec.data.className} · level {rec.data.level}</Text>
                      <Text size="xs" tone="muted" mt="xs">Played by {rec.owner}</Text>
                    </Column>
                    {gm && <Icon icon={GripVertical} size="md" tone="muted" shrink aria-label="Drag onto the map" />}
                  </Row>
                  <Grid columns={3} gap="sm">
                    <Stat label="HP" value={`${rec.data.hpCurrent}${d ? ` / ${d.maxHp}` : ''}`} icon={<Heart size="sm" />} />
                    <Stat label="AC" value={d ? `${d.ac}` : '–'} icon={<Shield size="sm" />} />
                    <Stat label="Init" value={d ? (d.initiative >= 0 ? `+${d.initiative}` : `${d.initiative}`) : '–'} />
                  </Grid>
                  <Row wrap align="stretch" className="mt-auto">
                    <LinkButton size="sm" grow to={`/c/${cid}/characters/${rec.id}`}><ScrollText size="sm" /> {mine ? 'Open sheet' : 'View sheet'}</LinkButton>
                    <Button size="sm" aria-label={`Open ${rec.data.name || 'character'} to the side`} title="Open to the side" onClick={() => openSheetInDock(rec.id)}><PanelRight size="sm" /></Button>
                    <Button size="sm" aria-label={`Pop out ${rec.data.name || 'character'}'s sheet`} title="Pop out" onClick={() => popOutSheet(cid, rec.id)}><AppWindow size="sm" /></Button>
                    {gm && <Button size="sm" onClick={() => placeOnMap(rec)}><MapIcon size="sm" /> Place</Button>}
                    {(gm || mine) && (
                      <Button variant="ghost" size="sm" aria-label={`Delete ${rec.data.name}`} onClick={async () => {
                        const ok = await confirmDialog({
                          title: `Delete ${rec.data.name || 'this character'}?`,
                          message: 'Their tokens stay on the map.',
                          confirmLabel: 'Delete character', tone: 'danger',
                        });
                        if (!ok) return;
                        try {
                          await live.deleteCharacter(rec.id);
                          setCharacters(characters.filter(c => c.id !== rec.id));
                        } catch (e) {
                          showToast((e as Error).message, 'error');
                        }
                      }}><Trash2 size="sm" /></Button>
                    )}
                  </Row>
                  {gm && <Chip tone="muted">drag to the map</Chip>}
                </Card>
              </ListItem>
            );
          })}
        </Grid>
      </PageBody>
    </Page>
  );
}

function Stat({ label, value, icon }: { label: string; value: string; icon?: ReactNode }) {
  return (
    <Card surface="inset" textCenter>
      <Row justify="center" gap="xs">{icon}<Label as="span">{label}</Label></Row>
      <Text size="lg" tone="parch" font="display" numeric>{value}</Text>
    </Card>
  );
}
