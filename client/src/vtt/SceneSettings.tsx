// GM: the scene on screen (ScenePicker) and its settings: battlemap upload (with automatic grid detection), grid type and look,
// feet per cell, calibration, dynamic fog and lighting, layers on or off.
import { useEffect, useRef, useState } from 'react';
import { Crosshair, ImagePlus, Trash2 } from '../ui/icons';
import type { Lighting, Scene } from '../../../shared/types';
import { api, imageSize } from '../lib/api';
import { live } from '../lib/socket';
import { useStore } from '../lib/store';
import { detectMapGrid } from './gridDetect';
import ScenePicker from './ScenePicker';
import { Button, Checkbox, ConfirmButton, Dialog, Divider, Field, Icon, Input, Card, Dropdown, Grid, ColorPicker, P, Caption, Row } from '../ui';
import { DRAW_COLORS } from '../../../shared/drawColors';

const LAYERS: { key: keyof Scene['layers']; label: string }[] = [
  { key: 'map', label: 'Map' },
  { key: 'grid', label: 'Grid' },
  { key: 'tokens', label: 'Tokens' },
  { key: 'fog', label: 'Fog' },
];

interface SceneSettingsProps { scene: Scene; onClose: () => void; onCalibrate: () => void }

export default function SceneSettings(props: SceneSettingsProps) {
  return (
    <Dialog title={`Scene · ${props.scene.name}`} onClose={props.onClose} size="lg">
      <ScenePicker />
      <Divider orientation="horizontal" className="my-5" />
      {/* Keyed: another scene starts with its own fields, and a slider value still waiting goes to the scene it was set on. */}
      <SceneForm key={props.scene.id} {...props} />
    </Dialog>
  );
}

function SceneForm({ scene, onClose, onCalibrate }: SceneSettingsProps) {
  const showToast = useStore(s => s.showToast);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Scene>) => live.updateScene(scene.id, patch as never);
  const opacity = useSlider(scene.gridOpacity, gridOpacity => set({ gridOpacity }));

  const onMap = async (file: File) => {
    setBusy(true);
    try {
      const { url } = await api.upload(file);
      const { w, h } = await imageSize(url);
      // The detector models square cells only, so hex scenes keep their grid. No confident grid (or a
      // failed analysis) leaves the current size and offset alone.
      // The Grid type control is disabled while busy, so scene.gridType is still the type this upload began with.
      const grid = scene.gridType === 'square' ? await detectMapGrid(url).catch(() => null) : null;
      set({ mapUrl: url, mapWidth: w, mapHeight: h, ...(grid && { gridPx: grid.gridPx, offsetX: grid.offsetX, offsetY: grid.offsetY }) });
      showToast(grid ? `Battlemap set (${w}×${h}). Grid detected: ${grid.gridPx}px cells.`
        : scene.gridType === 'square' ? `Battlemap set (${w}×${h}). No grid found; set the cell size by hand.`
        : `Battlemap set (${w}×${h}).`);
    } catch (e) {
      showToast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
      <Grid columns={{ md: 2 }} gap="xl">
        <div className="space-y-4">
          <Field label="Scene name">
            <Input defaultValue={scene.name} onBlur={e => e.target.value.trim() && e.target.value !== scene.name && set({ name: e.target.value.trim() } as Partial<Scene>)} maxLength={60} />
          </Field>
          <Card as="label" surface="inset" interactive gap="md" className={`flex items-center cursor-pointer has-disabled:cursor-not-allowed ${busy ? 'opacity-60' : ''}`}>
            <Icon icon={ImagePlus} size="md" tone="gold" />
            <P as="span" className="flex-1">
              <P as="span" tone="parch" className="block">{scene.mapUrl ? 'Replace battlemap' : 'Upload battlemap'}</P>
              <Caption as="span">PNG, JPG or WebP. Its pixel size becomes the map's size.</Caption>
            </P>
            <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={e => { const f = e.target.files?.[0]; if (f) void onMap(f); e.target.value = ''; }} />
          </Card>
          <Grid columns={2} gap="md">
            <Field label="Grid type">
              <Dropdown<'square' | 'hex'> value={scene.gridType} onChange={gridType => set({ gridType })} disabled={busy}
                options={[{ value: 'square', label: 'Square' }, { value: 'hex', label: 'Hex (flat-top)' }]} />
            </Field>
            <Field label="Feet per cell">
              <Input type="number" numeric min={1} max={100} value={scene.ftPerCell} onChange={e => set({ ftPerCell: Math.max(1, Number(e.target.value) || 5) })} />
            </Field>
          </Grid>
          <Button block onClick={() => { onClose(); onCalibrate(); }}><Crosshair size="md" /> Calibrate from a known distance</Button>
          <Caption>Click a grid corner first ({scene.gridType === 'hex' ? 'the left corner of a hex' : 'where two lines cross'}), then a second one a known distance away, and enter that distance in feet. This sets the cell size and lines the grid up with your first click.</Caption>
          <Grid columns={2} gap="md">
            {/* group: the picker's trigger names itself ("Grid colour: Gold"), so the caption cannot be a <label for>. */}
            <Field label="Grid colour" group>
              <ColorPicker label="Grid colour" options={DRAW_COLORS} value={scene.gridColor} onChange={v => set({ gridColor: v })} />
            </Field>
            <Field label={`Grid opacity · ${Math.round(opacity.value * 100)}%`}>
              <input type="range" min={0} max={1} step={0.05} value={opacity.value} onChange={e => opacity.change(Number(e.target.value))} className="accent-[var(--color-gold)] mt-2" />
            </Field>
          </Grid>
        </div>
        <div className="space-y-4">
          <Checkbox label="Dynamic fog (line of sight)" checked={!!scene.vision} onChange={e => set({ vision: e.target.checked })} />
          <Field label="Lighting">
            <Dropdown<Lighting> value={scene.lighting ?? 'bright'} onChange={lighting => set({ lighting })} disabled={!scene.vision}
              options={[{ value: 'bright', label: 'Bright light' }, { value: 'dim', label: 'Dim light' }, { value: 'dark', label: 'Darkness' }]} />
          </Field>
          <Caption>
            Players see only what their characters' tokens can see past the walls you draw. In darkness a token sees as far as its
            darkvision or the light it carries. Explored areas are kept with the scene and shared by all players; "Cover the whole map"
            clears them. {scene.walls?.length ? `${scene.walls.length} wall${scene.walls.length === 1 ? '' : 's'} on this map.` : 'No walls yet.'}
          </Caption>
          {!!scene.walls?.length && (
            <ConfirmButton variant="danger" size="sm" label="Remove all walls" idle={<><Trash2 size="sm" /> Remove all walls</>} armed="Remove all walls?"
              onConfirm={() => set({ walls: [] })} />
          )}
          <Field group label="Layers">
            <Row wrap gap="lg" role="group" aria-label="Layers">
              {LAYERS.map(({ key, label }) => (
                <Checkbox key={key} label={label} checked={scene.layers[key]}
                  onChange={e => set({ layers: { ...scene.layers, [key]: e.target.checked } })} />
              ))}
            </Row>
          </Field>
          <Divider orientation="horizontal" pad="lg">
            <ConfirmButton variant="danger" size="sm" label={`Delete ${scene.name}`} idle={<><Trash2 size="sm" /> Delete scene</>} armed="Delete scene?"
              onConfirm={() => { live.deleteScene(scene.id); onClose(); }} />
          </Divider>
        </div>
      </Grid>
  );
}

/** A range input fires on every pixel of a drag. The thumb follows the pointer at once, while the scene (which every
 *  client re-renders) gets at most one update per 150 ms, always ending on the last value. The local value is dropped
 *  once the scene catches up with it, so later changes from elsewhere show through. */
function useSlider(saved: number, send: (value: number) => void) {
  const [local, setLocal] = useState<number | null>(null);
  const queued = useRef(saved);
  const timer = useRef<number | undefined>(undefined);
  const sendRef = useRef(send);
  sendRef.current = send;

  const flush = () => {
    timer.current = undefined;
    sendRef.current(queued.current);
  };
  // Closing the dialog mid-throttle still sends the last value.
  useEffect(() => () => { if (timer.current !== undefined) { window.clearTimeout(timer.current); flush(); } }, []);
  useEffect(() => { setLocal(l => (l === saved ? null : l)); }, [saved]);

  return {
    value: local ?? saved,
    change: (value: number) => {
      // A value equal to the scene's gets no echo that would clear it, so it must not become a local override.
      setLocal(value === saved ? null : value);
      queued.current = value;
      if (timer.current === undefined) timer.current = window.setTimeout(flush, 150);
    },
  };
}
