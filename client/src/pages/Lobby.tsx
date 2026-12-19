// Entry screen: who you are, which campaign, and whether you sit as GM or a player.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Crown, Plus, Swords, Trash2, UserRound } from '../ui/icons';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { bindSocket, leaveCampaign, socket } from '../lib/socket';
import type { CampaignSummary, CharacterRecord, Ruleset } from '../../../shared/types';
import { RULESET_LABEL } from '../lib/ruleset';
import { Avatar, Box, Button, Card, Chip, Column, Dialog, Dropdown, EmptyState, Field, Heading, Input, List, ListItem, Page, PageBody, Row, Section, Text, Label, Toolbar, TwoColumn, confirmDialog } from '../ui';

export default function Lobby() {
  const navigate = useNavigate();
  const identity = useStore(s => s.identity);
  const setIdentity = useStore(s => s.setIdentity);
  const showToast = useStore(s => s.showToast);
  const [name, setName] = useState(identity?.name ?? '');
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [newName, setNewName] = useState('');
  const [newRuleset, setNewRuleset] = useState<Ruleset>('2024');
  const [loading, setLoading] = useState(true);
  const [pick, setPick] = useState<{ campaign: CampaignSummary; characters: CharacterRecord[] } | null>(null);

  const load = () => api.campaigns().then(setCampaigns).catch(() => showToast('Could not reach the server.', 'error')).finally(() => setLoading(false));
  // Arriving here leaves any campaign this tab was in: no presence, toasts or sound cues from that table, and no rejoin on reconnect.
  useEffect(() => { bindSocket(); if (!socket.connected) socket.connect(); leaveCampaign(); void load(); }, []);

  const ensureName = () => {
    const n = name.trim();
    if (!n) { showToast('Enter a display name first.', 'error'); return null; }
    return n;
  };

  const joinAsGm = (c: CampaignSummary) => {
    const n = ensureName(); if (!n) return;
    setIdentity({ name: n, role: 'gm', characterId: null });
    navigate(`/c/${c.id}/table`);
  };

  const joinAsPlayer = async (c: CampaignSummary) => {
    if (!ensureName()) return;
    const data = await api.campaign(c.id);
    setPick({ campaign: c, characters: data.characters });
  };

  const choose = (c: CampaignSummary, characterId: number | null) => {
    const n = ensureName(); if (!n) return;
    setIdentity({ name: n, role: 'player', characterId });
    navigate(characterId ? `/c/${c.id}/characters/${characterId}` : `/c/${c.id}/table`);
  };

  const create = async () => {
    const t = newName.trim();
    if (!t) return;
    const c = await api.createCampaign(t, newRuleset);
    setNewName('');
    setCampaigns(cs => [c, ...cs]);
  };

  return (
    <Box height="minFull">
      <Page>
        <PageBody>
          <TwoColumn ratio="intro">
            <Section>
              <Label mb="md">Local tabletop · D&amp;D 5e SRD</Label>
              <Heading level={1} size="hero" leading="title">Grimoire</Heading>
              <Text tone="muted" leading="relaxed" mt="lg" className="max-w-md">
                A virtual tabletop that lives on your machine. Build characters, run the map, roll in the open or in secret.
                Everything persists in a single local file, and anyone on your network can join from a browser.
              </Text>
              <Card mt="2xl">
                <Field label="Your name">
                  <Input size="lg" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Mara" maxLength={40} aria-label="Your name" />
                </Field>
              </Card>
            </Section>

            <Section stack="xl" delay>
              <Toolbar justify="between">
                <Heading level={2} size="xl" font="body">Campaigns</Heading>
                <Text as="span" size="xs" tone="muted">{campaigns.length} saved</Text>
              </Toolbar>
              {loading && <Text tone="muted" size="sm">Loading…</Text>}
              {!loading && campaigns.length === 0 && (
                <EmptyState icon={<Swords size="lg" />} title="No campaigns yet">Create one below, then sit down at the table.</EmptyState>
              )}
              <List gap="md">
                {campaigns.map(c => (
                  <ListItem key={c.id}>
                    <Card interactive>
                      <Row wrap gap="md">
                        {/* An explicit 10rem basis, not the name's content width: the buttons wrap below the name only when 10rem does not fit beside them. */}
                        <Column grow basis="10rem" gap="none">
                          <Text size="lg" tone="parch" font="display">{c.name}</Text>
                          <Text size="xs" tone="muted">Started {new Date(c.createdAt).toLocaleDateString()} <Chip tone="gold" className="ml-2">{RULESET_LABEL[c.ruleset]}</Chip></Text>
                        </Column>
                        <Button variant="primary" size="sm" onClick={() => joinAsGm(c)}><Crown size="sm" /> Run as GM</Button>
                        <Button size="sm" onClick={() => joinAsPlayer(c)}><UserRound size="sm" /> Play</Button>
                        <Button variant="ghost" size="sm" aria-label={`Delete ${c.name}`} onClick={async () => {
                          const ok = await confirmDialog({
                            title: `Delete "${c.name}"?`,
                            message: 'Everything in the campaign is deleted with it. This can\'t be undone.',
                            confirmLabel: 'Delete campaign', tone: 'danger',
                          });
                          if (!ok) return;
                          await api.deleteCampaign(c.id); setCampaigns(cs => cs.filter(x => x.id !== c.id));
                        }}><Trash2 size="sm" /></Button>
                      </Row>
                    </Card>
                  </ListItem>
                ))}
              </List>
              <Card as="form" onSubmit={(e) => { e.preventDefault(); void create(); }}>
                <Row gap="sm" align="stretch">
                  <Input grow value={newName} onChange={e => setNewName(e.target.value)} placeholder="New campaign name" aria-label="New campaign name" maxLength={80} />
                  <Dropdown value={newRuleset} onChange={setNewRuleset} aria-label="Ruleset for the new campaign"
                    options={[{ value: '2024' as Ruleset, label: RULESET_LABEL['2024'] }, { value: '2014' as Ruleset, label: RULESET_LABEL['2014'] }]} />
                  <Button variant="primary" type="submit" disabled={!newName.trim()}><Plus size="md" /> Create</Button>
                </Row>
              </Card>
            </Section>
          </TwoColumn>
        </PageBody>
      </Page>

      {pick && (
        <Dialog title={`Sit down at ${pick.campaign.name}`} onClose={() => setPick(null)}>
          <Column gap="lg">
            <Text tone="muted" size="sm">Choose the character you play, or sit as an observer.</Text>
            <List gap="sm">
              {pick.characters.map(ch => (
                <ListItem key={ch.id}>
                  <Card as="button" surface="inset" onClick={() => choose(pick.campaign, ch.id)}>
                    <Row gap="md" as="span">
                      <Avatar size="sm" tone="plain" initial={(ch.data.name || '?').slice(0, 1)} />
                      <Column grow as="span" gap="none">
                        <Text as="span" tone="parch" block>{ch.data.name || 'Unnamed'}</Text>
                        <Text as="span" size="xs" tone="muted">Level {ch.data.level} · played by {ch.owner}</Text>
                      </Column>
                    </Row>
                  </Card>
                </ListItem>
              ))}
            </List>
            <Row wrap align="stretch">
              <Button onClick={() => choose(pick.campaign, null)}>Observe only</Button>
              <Button variant="primary" onClick={() => { setPick(null); const c = pick.campaign; setIdentity({ name: name.trim(), role: 'player', characterId: null }); navigate(`/c/${c.id}/characters/new`); }}>
                <Plus size="sm" /> Create a character
              </Button>
            </Row>
          </Column>
        </Dialog>
      )}
    </Box>
  );
}
