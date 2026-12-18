// All scenes (GM only): every scene in the campaign, with the same create / open / show-to-players actions as the Table's scene bar, plus delete.
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Eye, ImageOff, Layers, Map as MapIcon, Plus, SearchX, Trash2 } from '../ui/icons';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import { useCreateScene } from '../vtt/useCreateScene';
import { Box, Button, Card, Chip, Column, ConfirmButton, Dialog, EmptyState, Field, Heading, Input, List, ListItem, Page, PageHeader, PageBody, Row, SearchInput } from '../ui';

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

  const newScene = <Button variant="gold" onClick={() => setCreating(true)}><Plus size={15} /> New scene</Button>;

  return (
    <Page>
      <PageHeader title="All scenes" actions={newScene} />
      <PageBody>
      <Box as="section" column gap="4" minWidth0 aria-label="Scene list">
        {scenes.length > 0 && (
          <SearchInput type="search" placeholder="Search by name" value={query} aria-label="Search scenes"
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape' && query) { e.preventDefault(); setQuery(''); } }} />
        )}
        {scenes.length === 0 ? (
          <EmptyState icon={<Layers size={28} />} title="No scenes yet">
            <Button variant="gold" onClick={() => setCreating(true)}><Plus size={15} /> New scene</Button>
          </EmptyState>
        ) : shown.length === 0 ? (
          <EmptyState icon={<SearchX size={28} />} title={`No scenes match “${query.trim()}”`}>
            <Button onClick={() => setQuery('')}>Clear search</Button>
          </EmptyState>
        ) : (
          <List gap="2">
            {shown.map(s => {
              const isLive = s.id === activeSceneId;
              return (
                <ListItem key={s.id}>
                  <Card pad="4">
                    <Row align="center" gap="md">
                      {/* Keyed by URL so a replaced map gets a fresh load attempt instead of a stale error state. */}
                      <SceneThumb key={s.mapUrl ?? ''} url={s.mapUrl} name={s.name} />
                      <Heading level={2} size="lg" font="display" truncate className="flex-1 min-w-0">{s.name}</Heading>
                      {isLive && <Chip tone="ally">Live</Chip>}
                      {s.id === viewingId && !isLive && <Chip tone="muted">On your screen</Chip>}
                      {!isLive && (
                        <Button variant="gold" size="sm" onClick={() => live.activateScene(s.id)} title="Show this scene to players">
                          <Eye size={14} /> Show to players
                        </Button>
                      )}
                      <Button size="sm" onClick={() => open(s.id)} aria-label={`Open ${s.name} on the table`}>
                        <MapIcon size={14} /> Open
                      </Button>
                      <ConfirmButton variant="ghost" size="sm" label={`Delete ${s.name}`} idle={<Trash2 size={14} />} armed="Delete?"
                        onConfirm={() => live.deleteScene(s.id)} />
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

/** Fixed 16:9 box so cards line up and nothing shifts while the image loads; a placeholder fills it when there's no map or it fails. */
function SceneThumb({ url, name }: { url: string | null; name: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="w-32 aspect-video shrink-0 overflow-hidden rounded-md border border-line-soft bg-panel-2 grid place-items-center">
      {url && !failed
        ? <img src={url} alt={name} loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover" />
        : <ImageOff size={20} className="text-muted" role="img" aria-label={`${name}: no map image`} />}
    </div>
  );
}

/** Name the new scene, then create it with the scene bar's flow. It opens on the GM's screen; we stay on this page. */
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
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="gold" disabled={!name.trim() || busy}>{busy ? 'Creating…' : 'Create scene'}</Button>
        </Row>
      </Column>
    </Dialog>
  );
}
