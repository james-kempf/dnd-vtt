// GM: which scene is on screen, whether the players are on it, and a new one. At the top of the scene settings, and on
// its own when no scene is on screen.
import { useState } from 'react';
import { Eye, Plus } from '../ui/icons';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import { useCreateScene } from './useCreateScene';
import { Button, Caption, Chip, Dropdown, Field, Grid, Input, Row } from '../ui';

export default function ScenePicker() {
  const scenes = useStore(s => s.scenes);
  const activeSceneId = useStore(s => s.activeSceneId);
  const sceneId = useStore(s => s.scene?.id);
  const showToast = useStore(s => s.showToast);
  const [name, setName] = useState('');
  const { create: createScene, busy } = useCreateScene();
  const liveName = scenes.find(s => s.id === activeSceneId)?.name;

  const create = async () => {
    try {
      if (await createScene(name)) setName('');
    } catch (e) {
      showToast((e as Error).message, 'error');
    }
  };

  return (
    <Grid columns={{ md: 2 }} gap="xl" rowGap="md">
      <div>
        <Field label="Scene on your screen">
          <Dropdown width="full" value={sceneId} disabled={scenes.length === 0} placeholder={scenes.length ? 'Choose a scene' : 'No scenes yet'}
            onChange={id => live.viewScene(id)}
            options={scenes.map(s => ({ value: s.id, label: `${s.name}${s.id === activeSceneId ? ' · live' : ''}` }))} />
        </Field>
        <Row wrap className="mt-2 min-h-7">
          {sceneId !== undefined && sceneId === activeSceneId
            ? <><Chip tone="ally"><Eye size="sm" /> Live</Chip><Caption as="span">Players see this scene.</Caption></>
            : <Caption as="span" className="min-w-0 flex-1 truncate">{liveName ? `Players are on ${liveName}.` : 'Players see no scene.'}</Caption>}
          {sceneId !== undefined && sceneId !== activeSceneId && (
            <Button variant="primary" size="sm" onClick={() => live.activateScene(sceneId)}><Eye size="sm" /> Show to players</Button>
          )}
        </Row>
      </div>
      <form onSubmit={e => { e.preventDefault(); void create(); }}>
        <Row align="end">
          <Field label="New scene" className="flex-1">
            <Input placeholder="Name" value={name} onChange={e => setName(e.target.value)} maxLength={60} />
          </Field>
          <Button type="submit" disabled={!name.trim() || busy}><Plus size="sm" /> Create</Button>
        </Row>
      </form>
    </Grid>
  );
}
