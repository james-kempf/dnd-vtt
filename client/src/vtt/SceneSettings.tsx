// GM settings for one scene: battlemap upload, grid size/offset/colour, feet per cell, calibration.
import { useState } from 'react';
import { Crosshair, ImagePlus, Trash2 } from 'lucide-react';
import type { Scene } from '../../../shared/types';
import { api, imageSize } from '../lib/api';
import { live } from '../lib/socket';
import { useStore } from '../lib/store';
import { Field, Modal, NumberStepper } from '../components/ui';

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
      set({ mapUrl: url, mapWidth: w, mapHeight: h });
      showToast(`Battlemap set (${w}×${h}).`);
    } catch (e) {
      showToast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Scene · ${scene.name}`} onClose={onClose} wide>
      <div className="grid md:grid-cols-2 gap-6">
        <div className="space-y-4">
          <Field label="Scene name">
            <input className="input" defaultValue={scene.name} onBlur={e => e.target.value.trim() && e.target.value !== scene.name && set({ name: e.target.value.trim() } as Partial<Scene>)} maxLength={60} aria-label="Scene name" />
          </Field>
          <label className={`panel-2 p-4 flex items-center gap-3 cursor-pointer card-lift ${busy ? 'opacity-60' : ''}`}>
            <ImagePlus size={20} className="text-gold" />
            <span className="flex-1 text-sm">
              <span className="block text-parch">{scene.mapUrl ? 'Replace battlemap' : 'Upload battlemap'}</span>
              <span className="text-xs text-muted">PNG, JPG or WebP. Its pixel size becomes the map's size.</span>
            </span>
            <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={e => { const f = e.target.files?.[0]; if (f) void onMap(f); e.target.value = ''; }} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Grid type">
              <select className="input sel" value={scene.gridType} onChange={e => set({ gridType: e.target.value as 'square' | 'hex' })}>
                <option value="square">Square</option>
                <option value="hex">Hex (flat-top)</option>
              </select>
            </Field>
            <Field label="Feet per cell">
              <input type="number" min={1} max={100} className="input stat-num" value={scene.ftPerCell} onChange={e => set({ ftPerCell: Math.max(1, Number(e.target.value) || 5) })} aria-label="Feet per cell" />
            </Field>
          </div>
          <button className="btn w-full" onClick={() => { onClose(); onCalibrate(); }}><Crosshair size={15} /> Calibrate from a known distance</button>
          <p className="text-xs text-muted leading-relaxed">Calibrate: click two points on the map that are a known distance apart, then enter that distance in feet.</p>
        </div>
        <div className="space-y-4">
          <Field label={`Cell size · ${scene.gridPx}px`}>
            <input type="range" min={20} max={200} value={scene.gridPx} onChange={e => set({ gridPx: Number(e.target.value) })} className="accent-[var(--color-gold)]" aria-label="Cell size" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Offset X">
              <NumberStepper label="Offset X" value={scene.offsetX} min={0} max={scene.gridPx} onChange={n => set({ offsetX: n })} size="sm" />
            </Field>
            <Field label="Offset Y">
              <NumberStepper label="Offset Y" value={scene.offsetY} min={0} max={scene.gridPx} onChange={n => set({ offsetY: n })} size="sm" />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Grid colour">
              <input type="color" value={scene.gridColor} onChange={e => set({ gridColor: e.target.value })} className="h-9 w-full rounded-lg bg-transparent border border-line" aria-label="Grid colour" />
            </Field>
            <Field label={`Grid opacity · ${Math.round(scene.gridOpacity * 100)}%`}>
              <input type="range" min={0} max={1} step={0.05} value={scene.gridOpacity} onChange={e => set({ gridOpacity: Number(e.target.value) })} className="accent-[var(--color-gold)] mt-2" aria-label="Grid opacity" />
            </Field>
          </div>
          <div className="pt-4 border-t border-line-soft">
            <button className="btn btn-danger btn-sm" onClick={() => { if (confirm(`Delete scene "${scene.name}"?`)) { onDeleted(); onClose(); } }}>
              <Trash2 size={13} /> Delete scene
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
