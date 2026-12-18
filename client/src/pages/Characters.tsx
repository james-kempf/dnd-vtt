// Roster: every character in the campaign. Cards drag onto the map (GM) and open the sheet.
import type { ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AppWindow, Heart, Plus, PanelRight, ScrollText, Shield, Trash2, GripVertical, Map as MapIcon } from '../ui/icons';
import { popOutSheet } from '../lib/windows';
import { useStore } from '../lib/store';
import { useDeriveRefs } from '../lib/ruleset';
import { live } from '../lib/socket';
import { Avatar, Button, Card, Chip, EmptyState, Grid, Heading, Icon, Label, LinkButton, ListItem, Page, PageHeader, PageBody, Row, Column, Text } from '../ui';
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
        <Button variant="gold" onClick={() => navigate(`/c/${cid}/characters/new`)}><Plus size={15} /> New character</Button>
      } />
      <PageBody>
        {characters.length === 0 && (
          <EmptyState icon={<ScrollText size={28} />} title="No characters yet">Build the first one with the step-by-step creator.</EmptyState>
        )}
        <Grid as="ul" columns={{ xs: 1, sm: 2, xl: 3 }} gap="lg">
          {characters.map(rec => {
            const d = refs ? deriveCharacter(rec.data, refs) : null;
            const mine = identity.characterId === rec.id || rec.owner === identity.name;
            const drop = characterDrop(rec, refs);
            return (
              <ListItem key={rec.id}>
                <Card as="article" interactive pad="4" height="full" column gap="3" enter
                  draggable={gm}
                  onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(drop)); e.dataTransfer.effectAllowed = 'copy'; }}>
                  <Row align="start" gap="md">
                    <Avatar size="lg" tone="gold" src={rec.data.portrait} initial={(rec.data.name || '?')[0]} />
                    <Column grow gap="none">
                      <Heading level={2} size="lg" font="display" truncate>{rec.data.name || 'Unnamed'}</Heading>
                      <Text size="xs" tone="muted" truncate capitalize>{rec.data.race} {rec.data.className} · level {rec.data.level}</Text>
                      <Text size="xs" tone="muted" mt="0.5">Played by {rec.owner}</Text>
                    </Column>
                    {gm && <Icon icon={GripVertical} size={16} tone="muted" shrink aria-label="Drag onto the map" />}
                  </Row>
                  <Grid columns={3} gap="sm">
                    <Stat label="HP" value={`${rec.data.hpCurrent}${d ? ` / ${d.maxHp}` : ''}`} icon={<Heart size={12} />} />
                    <Stat label="AC" value={d ? `${d.ac}` : '–'} icon={<Shield size={12} />} />
                    <Stat label="Init" value={d ? (d.initiative >= 0 ? `+${d.initiative}` : `${d.initiative}`) : '–'} />
                  </Grid>
                  <Row wrap align="stretch" className="mt-auto">
                    <LinkButton size="sm" fill to={`/c/${cid}/characters/${rec.id}`}><ScrollText size={14} /> {mine ? 'Open sheet' : 'View sheet'}</LinkButton>
                    <Button size="sm" aria-label={`Open ${rec.data.name || 'character'} to the side`} title="Open to the side" onClick={() => openSheetInDock(rec.id)}><PanelRight size={14} /></Button>
                    <Button size="sm" aria-label={`Pop out ${rec.data.name || 'character'}'s sheet`} title="Pop out" onClick={() => popOutSheet(cid, rec.id)}><AppWindow size={14} /></Button>
                    {gm && <Button size="sm" onClick={() => placeOnMap(rec)}><MapIcon size={14} /> Place</Button>}
                    {(gm || mine) && (
                      <Button variant="ghost" size="sm" aria-label={`Delete ${rec.data.name}`} onClick={async () => {
                        if (!confirm(`Delete ${rec.data.name || 'this character'}? Their tokens stay on the map.`)) return;
                        try {
                          await live.deleteCharacter(rec.id);
                          setCharacters(characters.filter(c => c.id !== rec.id));
                        } catch (e) {
                          showToast((e as Error).message, 'error');
                        }
                      }}><Trash2 size={14} /></Button>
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
    <Card tone="inset" padY="2" textCenter>
      <Row justify="center" gap="xs">{icon}<Label>{label}</Label></Row>
      <Text size="lg" tone="parch" font="display" numeric>{value}</Text>
    </Card>
  );
}
