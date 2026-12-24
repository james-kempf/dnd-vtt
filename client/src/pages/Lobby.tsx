// Entry screen: who you are, which campaign, and whether you sit as GM or a player.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Crown, Info, Plus, Swords, Trash2, UserRound } from '../ui/icons';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { bindSocket, leaveCampaign, socket } from '../lib/socket';
import type { CampaignSummary, CharacterRecord, Ruleset } from '../../../shared/types';
import { RULESET_LABEL } from '../lib/ruleset';
import { WelcomeTour } from '../components/WelcomeTour';
import { Avatar, Box, Button, Card, Chip, Column, Dialog, Dropdown, EmptyState, Field, Input, List, ListItem, Page, PageBody, Row, confirmDialog, H1, H2, H3, P, Caption, Label } from '../ui';

export default function Lobby() {
  const navigate = useNavigate();
  const identity = useStore(s => s.identity);
  const setIdentity = useStore(s => s.setIdentity);
  const showToast = useStore(s => s.showToast);
  const tourOpen = useStore(s => s.tourOpen);
  const setTourOpen = useStore(s => s.setTourOpen);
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
    const n = ensureName(); if (!n) return;
    const data = await api.campaign(c.id);
    // The server refuses anyone else's character on join; this only leaves them off the list.
    setPick({ campaign: c, characters: data.characters.filter(ch => ch.owner === n) });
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
    <Box className="min-h-full">
      <Page>
        <PageBody>
          <Column gap="2xl" className="mx-auto max-w-2xl">
            <Box as="section" enter>
              <Row justify="space-between" className="mb-3">
                <Label>Local tabletop · D&amp;D</Label>
                <Button variant="ghost" size="sm" aria-haspopup="dialog" onClick={() => setTourOpen(true)}><Info size="sm" /> Take the tour</Button>
              </Row>
              <H1>Grimoire</H1>
              <Card className="mt-8">
                <Field label="Your name">
                  <Input className="text-base" value={name} onChange={e => setName(e.target.value)} maxLength={40} />
                </Field>
              </Card>
            </Box>

            <Box as="section" enter className="space-y-6" style={{ animationDelay: '80ms' }}>
              <Row wrap justify="space-between">
                <H2>Campaigns</H2>
                <Caption as="span">{campaigns.length} saved</Caption>
              </Row>
              {loading && <P tone="muted">Loading…</P>}
              {!loading && campaigns.length === 0 && (
                <EmptyState icon={<Swords size="lg" />} title="No campaigns yet">Create one below.</EmptyState>
              )}
              <List gap="md">
                {campaigns.map(c => (
                  <ListItem key={c.id}>
                    <Card interactive>
                      <Row wrap gap="md">
                        {/* An explicit 10rem basis, not the name's content width: the buttons wrap below the name only when 10rem does not fit beside them. */}
                        <Column grow gap="none" className="basis-40">
                          <H3 as="p">{c.name}</H3>
                          <Caption>Started {new Date(c.createdAt).toLocaleDateString()} <Chip tone="gold" className="ml-2">{RULESET_LABEL[c.ruleset]}</Chip></Caption>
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
                  <Input grow value={newName} onChange={e => setNewName(e.target.value)} placeholder="New campaign name" maxLength={80} />
                  <Dropdown label="Rules" value={newRuleset} onChange={setNewRuleset}
                    options={[{ value: '2024' as Ruleset, label: RULESET_LABEL['2024'] }, { value: '2014' as Ruleset, label: RULESET_LABEL['2014'] }]} />
                  <Button variant="primary" type="submit" disabled={!newName.trim()}><Plus size="md" /> Create</Button>
                </Row>
              </Card>
            </Box>
          </Column>
        </PageBody>
      </Page>

      {tourOpen && <WelcomeTour onClose={() => setTourOpen(false)} />}

      {pick && (
        <Dialog title="Select Character" onClose={() => setPick(null)}>
          <Column gap="lg">
            {pick.characters.length === 0 ? (
              <EmptyState icon={<UserRound size="lg" />} title="No characters of yours yet">
                {`Nothing here was created by "${name.trim()}". Create a character, or sit as an observer.`}
              </EmptyState>
            ) : (
              <>
                <P tone="muted">Choose the character you play, or sit as an observer.</P>
                <List gap="sm">
                  {pick.characters.map(ch => (
                    <ListItem key={ch.id}>
                      <Card as="button" surface="inset" onClick={() => choose(pick.campaign, ch.id)}>
                        <Row gap="md" as="span">
                          <Avatar size="sm" fallback={(ch.data.name || '?').slice(0, 1)} />
                          <Column grow as="span" gap="none">
                            <P as="span" tone="parch" className="block">{ch.data.name || 'Unnamed'}</P>
                            <Caption as="span">Level {ch.data.level}</Caption>
                          </Column>
                        </Row>
                      </Card>
                    </ListItem>
                  ))}
                </List>
              </>
            )}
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
