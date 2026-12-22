// GM settings for one scene: battlemap upload (with automatic grid detection), grid size/offset/colour, feet per cell,
// calibration, dynamic fog and lighting.
import { useEffect, useRef, useState } from 'react';
import { Crosshair, ImagePlus, Trash2 } from '../ui/icons';
import type { Lighting, Scene } from '../../../shared/types';
import { api, imageSize } from '../lib/api';
import { live } from '../lib/socket';
import { useStore } from '../lib/store';
import { detectMapGrid } from './gridDetect';
import { Button, Checkbox, ConfirmButton, Dialog, Divider, Field, Icon, Input, NumberStepper, Card, Dropdown, Grid, ColorPicker, P, Caption } from '../ui';
import { DRAW_COLORS } from '../../../shared/drawColors';

export default function SceneSettings({ scene, onClose, onCalibrate }: {
  scene: Scene; onClose: () => void; onCalibrate: () => void;
}) {
  const showToast = useStore(s => s.showToast);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Scene>) => live.updateScene(scene.id, patch as never);
  const slide = useSliderPatch(scene, set);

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
    <Dialog title={`Scene · ${scene.name}`} onClose={onClose} size="lg">
      <Grid columns={{ md: 2 }} gap="xl">
        <div className="space-y-4">
          <Field label="Scene name">
            <Input defaultValue={scene.name} onBlur={e => e.target.value.trim() && e.target.value !== scene.name && set({ name: e.target.value.trim() } as Partial<Scene>)} maxLength={60} />
          </Field>
          <Card as="label" surface="inset" interactive pad="lg" gap="md" className={`flex items-center cursor-pointer ${busy ? 'opacity-60' : ''}`}>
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
          <Caption>Calibrate: click two points on the map that are a known distance apart, then enter that distance in feet.</Caption>
          <Divider orientation="horizontal" />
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
        </div>
        <div className="space-y-4">
          <Field label={`Cell size · ${slide.value('gridPx')}px`}>
            <input type="range" min={20} max={200} value={slide.value('gridPx')} onChange={e => slide.change({ gridPx: Number(e.target.value) })} className="accent-[var(--color-gold)]" />
          </Field>
          <Grid columns={2} gap="md">
            <Field label="Offset X" group>
              <NumberStepper label="Offset X" value={scene.offsetX} min={0} max={scene.gridPx} onChange={n => set({ offsetX: n })} />
            </Field>
            <Field label="Offset Y" group>
              <NumberStepper label="Offset Y" value={scene.offsetY} min={0} max={scene.gridPx} onChange={n => set({ offsetY: n })} />
            </Field>
          </Grid>
          <Grid columns={2} gap="md">
            {/* group: the picker's trigger names itself ("Grid colour: Gold"), so the caption cannot be a <label for>. */}
            <Field label="Grid colour" group>
              <ColorPicker label="Grid colour" options={DRAW_COLORS} value={scene.gridColor} onChange={v => set({ gridColor: v })} />
            </Field>
            <Field label={`Grid opacity · ${Math.round(slide.value('gridOpacity') * 100)}%`}>
              <input type="range" min={0} max={1} step={0.05} value={slide.value('gridOpacity')} onChange={e => slide.change({ gridOpacity: Number(e.target.value) })} className="accent-[var(--color-gold)] mt-2" />
            </Field>
          </Grid>
          <Divider orientation="horizontal" pad="lg">
            <ConfirmButton variant="danger" size="sm" label={`Delete ${scene.name}`} idle={<><Trash2 size="sm" /> Delete scene</>} armed="Delete scene?"
              onConfirm={() => { live.deleteScene(scene.id); onClose(); }} />
          </Divider>
        </div>
      </Grid>
    </Dialog>
  );
}

type SliderKey = 'gridPx' | 'gridOpacity';

/** Range inputs fire on every pixel of a drag. The thumb follows the pointer at once, while the scene (which every
 *  client re-renders) gets at most one update per 150 ms, always ending on the last value. A local value is dropped
 *  once the scene catches up with it, so later changes from elsewhere (map upload, calibration) show through. */
function useSliderPatch(scene: Scene, send: (patch: Partial<Scene>) => void) {
  const [local, setLocal] = useState<Partial<Pick<Scene, SliderKey>>>({});
  const queued = useRef<Partial<Scene>>({});
  const timer = useRef<number | undefined>(undefined);
  const sendRef = useRef(send);
  sendRef.current = send;

  const flush = () => {
    timer.current = undefined;
    const patch = queued.current;
    queued.current = {};
    if (Object.keys(patch).length) sendRef.current(patch);
  };
  // Closing the dialog mid-throttle still sends the last value.
  useEffect(() => () => { if (timer.current !== undefined) { window.clearTimeout(timer.current); flush(); } }, []);
  useEffect(() => {
    setLocal(l => {
      const next = { ...l };
      for (const k of Object.keys(next) as SliderKey[]) if (next[k] === scene[k]) delete next[k];
      return Object.keys(next).length === Object.keys(l).length ? l : next;
    });
  }, [scene.gridPx, scene.gridOpacity]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    value: (k: SliderKey) => local[k] ?? scene[k],
    change: (patch: Partial<Pick<Scene, SliderKey>>) => {
      // A value equal to the scene's gets no echo that would clear it, so it must not become a local override.
      setLocal(l => {
        const next = { ...l, ...patch };
        for (const k of Object.keys(patch) as SliderKey[]) if (patch[k] === scene[k]) delete next[k];
        return next;
      });
      Object.assign(queued.current, patch);
      if (timer.current === undefined) timer.current = window.setTimeout(flush, 150);
    },
  };
}
