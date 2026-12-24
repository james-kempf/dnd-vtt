// Scenes (GM only): every scene in the campaign, with the same create / open / show-to-players actions as the Table's scene settings, plus delete.
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Eye, Layers, Map as MapIcon, Plus, SearchX, Trash2 } from '../ui/icons';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import { useCreateScene } from '../vtt/useCreateScene';
import { Box, Button, Card, Chip, Column, ConfirmButton, Dialog, EmptyState, Field, Input, List, ListItem, Page, PageHeader, PageBody, Row, SearchInput, Thumbnail, H3 } from '../ui';

export default function Scenes() {
  const identity = useStore(s => s.identity)!;
  const scenes = useStore(s => s.scenes);
  const activeSceneId = useStore(s => s.activeSceneId);
  const viewingId = useStore(s => s.scene?.id ?? null);
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');

  // Players have no scene control; send them to the table like a missing route would.
  if (identity.role !== 'gm') return <Navigate to="../table" replace />;

  const open = (id: number) => {
    live.viewScene(id);
    navigate('../table');
  };

  // Derived on every render from the live list, so scenes created or renamed mid-search follow the filter.
  const needle = query.trim().toLowerCase();
  const shown = needle ? scenes.filter(s => s.name.toLowerCase().includes(needle)) : scenes;

  const newScene = <Button variant="primary" onClick={() => setCreating(true)}><Plus size="md" /> New scene</Button>;

  return (
    <Page>
      <PageHeader title="Scenes" actions={newScene} />
      <PageBody>
      <Box as="section" column gap="lg" minWidth0>
        {scenes.length > 0 && (
          <SearchInput type="search" placeholder="Search by name" value={query}
            onChange={e => setQuery(e.target.value)} onClear={() => setQuery('')} />
        )}
        {scenes.length === 0 ? (
          <EmptyState icon={<Layers size="lg" />} title="No scenes yet">
            <Button variant="primary" onClick={() => setCreating(true)}><Plus size="md" /> New scene</Button>
          </EmptyState>
        ) : shown.length === 0 ? (
          <EmptyState icon={<SearchX size="lg" />} title={`No scenes match “${query.trim()}”`}>
            <Button onClick={() => setQuery('')}>Clear search</Button>
          </EmptyState>
        ) : (
          <List gap="sm">
            {shown.map(s => {
              const isLive = s.id === activeSceneId;
              return (
                <ListItem key={s.id}>
                  <Card>
                    {/* In a narrow pane the buttons break onto a line below the name, and a chip below the name. */}
                    <Row wrap gap="md">
                      {/* Keyed by URL so a replaced map gets a fresh load attempt instead of a stale error state. */}
                      <Thumbnail key={s.mapUrl ?? ''} src={s.mapUrl} alt={s.name} />
                      <Row wrap grow gap="md" className="basis-32">
                        <H3 as="h2" className="wrap-anywhere grow basis-32 min-w-0">{s.name}</H3>
                        {isLive && <Chip tone="ally">Live</Chip>}
                        {s.id === viewingId && !isLive && <Chip tone="muted">On your screen</Chip>}
                      </Row>
                      <Row wrap gap="md" justify="end" className="ml-auto">
                        {!isLive && (
                          <Button variant="primary" size="sm" onClick={() => live.activateScene(s.id)} title="Show this scene to players">
                            <Eye size="sm" /> Show to players
                          </Button>
                        )}
                        <Button size="sm" onClick={() => open(s.id)}>
                          <MapIcon size="sm" /> Open
                        </Button>
                        <ConfirmButton variant="ghost" label={`Delete ${s.name}`} idle={<Trash2 size="sm" />} armed="Delete?"
                          onConfirm={() => live.deleteScene(s.id)} />
                      </Row>
                    </Row>
                  </Card>
                </ListItem>
              );
            })}
          </List>
        )}
      </Box>
      {creating && <NewSceneDialog onClose={() => setCreating(false)} />}
      </PageBody>
    </Page>
  );
}

/** Name the new scene, then create it as the Table's scene settings do. It opens on the GM's screen; we stay on this page. */
function NewSceneDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const { create, busy } = useCreateScene();
  const showToast = useStore(s => s.showToast);

  const submit = async () => {
    try {
      if (await create(name)) onClose();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not create the scene.', 'error');
    }
  };

  return (
    <Dialog title="New scene" onClose={onClose}>
      <Column as="form" gap="lg" onSubmit={e => { e.preventDefault(); void submit(); }}>
        <Field label="Scene name">
          <Input value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="e.g. Goblin cave" />
        </Field>
        <Row justify="end">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!name.trim() || busy}>{busy ? 'Creating…' : 'Create scene'}</Button>
        </Row>
      </Column>
    </Dialog>
  );
}
