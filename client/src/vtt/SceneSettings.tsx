// GM settings for one scene: battlemap upload (with automatic grid detection), grid size/offset/colour, feet per cell, calibration.
import { useState } from 'react';
import { Crosshair, ImagePlus, Trash2 } from 'lucide-react';
import type { Scene } from '../../../shared/types';
import { api, imageSize } from '../lib/api';
import { live } from '../lib/socket';
import { useStore } from '../lib/store';
import { detectMapGrid } from './gridDetect';
import { Button, Dialog, Field, Input, NumberStepper, Card, Dropdown, Grid, ColorPicker } from '../ui';
import { DRAW_COLORS } from '../../../shared/drawColors';

export default function SceneSettings({ scene, onClose, onCalibrate, onDeleted }: {
  scene: Scene; onClose: () => void; onCalibrate: () => void; onDeleted: () => void;
}) {
  const showToast = useStore(s => s.showToast);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Scene>) => live.updateScene(scene.id, patch as never);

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
    <Dialog title={`Scene · ${scene.name}`} onClose={onClose} size="wide">
      <div className="grid md:grid-cols-2 gap-6">
        <div className="space-y-4">
          <Field label="Scene name">
            <Input defaultValue={scene.name} onBlur={e => e.target.value.trim() && e.target.value !== scene.name && set({ name: e.target.value.trim() } as Partial<Scene>)} maxLength={60} aria-label="Scene name" />
          </Field>
          <Card as="label" tone="inset" interactive className={`p-4 flex items-center gap-3 cursor-pointer ${busy ? 'opacity-60' : ''}`}>
            <ImagePlus size={20} className="text-gold" />
            <span className="flex-1 text-sm">
              <span className="block text-parch">{scene.mapUrl ? 'Replace battlemap' : 'Upload battlemap'}</span>
              <span className="text-xs text-muted">PNG, JPG or WebP. Its pixel size becomes the map's size.</span>
            </span>
            <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={e => { const f = e.target.files?.[0]; if (f) void onMap(f); e.target.value = ''; }} />
          </Card>
          <Grid columns={2} gap="md">
            <Field label="Grid type">
              <Dropdown<'square' | 'hex'> value={scene.gridType} onChange={gridType => set({ gridType })} disabled={busy}
                options={[{ value: 'square', label: 'Square' }, { value: 'hex', label: 'Hex (flat-top)' }]} />
            </Field>
            <Field label="Feet per cell">
              <Input type="number" numeric min={1} max={100} value={scene.ftPerCell} onChange={e => set({ ftPerCell: Math.max(1, Number(e.target.value) || 5) })} aria-label="Feet per cell" />
            </Field>
          </Grid>
          <Button block onClick={() => { onClose(); onCalibrate(); }}><Crosshair size={15} /> Calibrate from a known distance</Button>
          <p className="text-xs text-muted leading-relaxed">Calibrate: click two points on the map that are a known distance apart, then enter that distance in feet.</p>
        </div>
        <div className="space-y-4">
          <Field label={`Cell size · ${scene.gridPx}px`}>
            <input type="range" min={20} max={200} value={scene.gridPx} onChange={e => set({ gridPx: Number(e.target.value) })} className="accent-[var(--color-gold)]" aria-label="Cell size" />
          </Field>
          <Grid columns={2} gap="md">
            <Field label="Offset X" group>
              <NumberStepper label="Offset X" value={scene.offsetX} min={0} max={scene.gridPx} onChange={n => set({ offsetX: n })} size="sm" />
            </Field>
            <Field label="Offset Y" group>
              <NumberStepper label="Offset Y" value={scene.offsetY} min={0} max={scene.gridPx} onChange={n => set({ offsetY: n })} size="sm" />
            </Field>
          </Grid>
          <Grid columns={2} gap="md">
            {/* group: the picker's trigger names itself ("Grid colour: Gold"), so the caption cannot be a <label for>. */}
            <Field label="Grid colour" group>
              <ColorPicker label="Grid colour" options={DRAW_COLORS} value={scene.gridColor} onChange={v => set({ gridColor: v })} />
            </Field>
            <Field label={`Grid opacity · ${Math.round(scene.gridOpacity * 100)}%`}>
              <input type="range" min={0} max={1} step={0.05} value={scene.gridOpacity} onChange={e => set({ gridOpacity: Number(e.target.value) })} className="accent-[var(--color-gold)] mt-2" aria-label="Grid opacity" />
            </Field>
          </Grid>
          <div className="pt-4 border-t border-line-soft">
            <Button variant="danger" size="sm" onClick={() => { if (confirm(`Delete scene "${scene.name}"?`)) { onDeleted(); onClose(); } }}>
              <Trash2 size={13} /> Delete scene
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
