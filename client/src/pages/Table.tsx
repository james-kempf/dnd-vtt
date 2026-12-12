// The VTT workspace: toolbar, battlemap canvas, floating initiative, scene bar (GM).
import { useEffect, useMemo, useState } from 'react';
import {
  Circle, Crosshair, Eraser, Eye, EyeOff, Layers, Minus, MousePointer2, Paintbrush, Pen, Pentagon,
  Plus, Ruler, Scan, Settings2, Square, Triangle, BoxSelect, CircleDashed, Sparkles, Moon, Map as MapIcon,
} from 'lucide-react';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import { api } from '../lib/api';
import MapCanvas, { FOG_TOOLS, type DropPayload, type Tool } from '../vtt/MapCanvas';
import TokenMenu from '../vtt/TokenMenu';
import Initiative from '../vtt/Initiative';
import SceneSettings from '../vtt/SceneSettings';
import { snapTopLeft } from '../vtt/geometry';
import { Empty } from '../components/ui';
import type { MonsterDef, Token } from '../../../shared/types';

const SIZE_FOR: Record<string, 1 | 2 | 3> = { tiny: 1, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 3 };

export default function Table() {
  const identity = useStore(s => s.identity)!;
  const gm = identity.role === 'gm';
  const scene = useStore(s => s.scene);
  const scenes = useStore(s => s.scenes);
  const activeSceneId = useStore(s => s.activeSceneId);
  const combat = useStore(s => s.combat);
  const campaignId = useStore(s => s.campaign?.id) ?? null;
  const showToast = useStore(s => s.showToast);

  const [tool, setTool] = useState<Tool>('select');
  const [fogMode, setFogMode] = useState<'reveal' | 'hide'>('reveal');
  const [selected, setSelected] = useState<string[]>([]);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [settings, setSettings] = useState(false);
  const [initOpen, setInitOpen] = useState(true);
  const [layersOpen, setLayersOpen] = useState(false);
  const [monsters, setMonsters] = useState<Map<string, MonsterDef>>(new Map());

  // GMs see the active scene by default; players receive it automatically.
  useEffect(() => {
    if (gm && activeSceneId && !scene) live.viewScene(activeSceneId);
  }, [gm, activeSceneId, scene]);

  useEffect(() => {
    if (!campaignId) return;
    api.monsters(campaignId).then(list => setMonsters(new Map(list.map(m => [m.id, m])))).catch(() => undefined);
  }, [campaignId]);

  // Tool shortcuts (GM and players alike) — ignored while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/input|textarea|select/i.test((e.target as HTMLElement).tagName)) return;
      const map: Record<string, Tool> = { v: 'select', r: 'ruler', p: 'ping', d: 'draw', c: 'cone', o: 'circle', q: 'cube', l: 'line', b: 'fog-brush' };
      const t = map[e.key.toLowerCase()];
      if (t && (gm || !FOG_TOOLS.includes(t))) setTool(t);
      if (e.key === 'Delete' && gm && selected.length && scene) selected.forEach(id => live.removeToken(scene.id, id));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [gm, selected, scene]);

  const selectedTokens = useMemo(() => (scene?.tokens ?? []).filter(t => selected.includes(t.id)), [scene, selected]);
  const turnId = combat.active ? combat.entries[combat.turn]?.tokenId ?? null : null;

  if (!scene) {
    return (
      <div className="p-8">
        <Empty icon={<MapIcon size={30} />} title={gm ? 'No scene is on screen' : 'Waiting for the GM to open a scene'}>
          {gm && scenes.length === 0 ? 'Create a scene from the bar below.' : gm ? 'Pick a scene from the bar below.' : 'The table will appear here as soon as a map is shown.'}
        </Empty>
        {gm && <SceneBar />}
      </div>
    );
  }

  const placeToken = (p: DropPayload, at: { x: number; y: number }) => {
    if (!scene) return;
    const snapped = snapTopLeft(scene, at.x - (p.size * scene.gridPx) / 2, at.y - (p.size * scene.gridPx) / 2, p.size);
    const token: Token = {
      id: '', kind: p.kind, name: p.name, x: snapped.x, y: snapped.y, size: p.size,
      faction: p.kind === 'pc' ? 'ally' : p.kind === 'monster' ? 'enemy' : 'neutral',
      hp: p.hp, maxHp: p.maxHp, conditions: [], portrait: p.portrait, refId: p.refId,
      hidden: false, layer: 'token',
    };
    live.upsertToken(scene.id, token);
  };

  const calibrate = (px: number) => {
    const raw = window.prompt(`How many feet is that line? (It is ${Math.round(px)} screen-independent map pixels.)`, '30');
    const feet = Number(raw);
    if (!feet || feet <= 0) return;
    const cells = feet / scene.ftPerCell;
    const grid = Math.max(20, Math.min(200, Math.round(px / cells)));
    live.updateScene(scene.id, { gridPx: grid });
    setTool('select');
    showToast(`Cell size set to ${grid}px (${scene.ftPerCell} ft per cell).`);
  };

  const Tb = ({ t, label, icon: Icon }: { t: Tool; label: string; icon: typeof Circle }) => (
    <button key={t} onClick={() => setTool(t)} aria-pressed={tool === t} aria-label={label} title={label}
      className={`h-9 w-9 grid place-items-center rounded-lg transition-colors ${tool === t ? 'bg-gold-deep/30 text-gold border border-gold-deep' : 'text-muted hover:text-parch hover:bg-panel-3 border border-transparent'}`}>
      <Icon size={17} />
    </button>
  );
  const iconBtn = 'h-9 w-9 grid place-items-center rounded-lg text-muted hover:text-parch hover:bg-panel-3';

  return (
    <div className="h-full flex flex-col min-h-0">
      <div className="flex-1 min-h-0 relative">
        <MapCanvas
          scene={scene}
          gm={gm}
          me={{ name: identity.name, characterId: identity.characterId }}
          tool={tool}
          fogMode={fogMode}
          selected={selected}
          onSelect={setSelected}
          turnTokenId={turnId}
          onTokenMenu={(id, x, y) => setMenu({ id, x, y })}
          onCalibrated={calibrate}
          onDropToken={placeToken}
        />
        <div className="absolute top-3 left-3 z-20">
          <Initiative gm={gm} selectedTokens={selectedTokens} monsters={monsters} collapsed={!initOpen} onToggle={() => setInitOpen(o => !o)} />
        </div>
        {gm && (
          <div className="absolute top-3 right-3 z-20 max-w-[calc(100%-6rem)]">
            <SceneBar floating />
          </div>
        )}
        {gm && menu && scene.tokens.some(t => t.id === menu.id) && (
          <TokenMenu sceneId={scene.id} token={scene.tokens.find(t => t.id === menu.id)!} x={menu.x} y={menu.y} onClose={() => setMenu(null)} />
        )}

        <div className="absolute bottom-3 inset-x-3 z-20 flex flex-col items-center gap-2 pointer-events-none">
          {gm && layersOpen && (
            <div className="pointer-events-auto panel p-1.5 flex flex-wrap items-center justify-center gap-1 shadow-xl" role="group" aria-label="Layers">
              {(['map', 'grid', 'secret', 'tokens', 'fog'] as const).map(l => (
                <button key={l} aria-pressed={scene.layers[l]} onClick={() => live.updateScene(scene.id, { layers: { ...scene.layers, [l]: !scene.layers[l] } })}
                  className={`chip capitalize ${scene.layers[l] ? 'text-gold border-gold-deep' : 'text-muted'}`}>{l}</button>
              ))}
            </div>
          )}
          <div className="pointer-events-auto panel flex flex-wrap items-center justify-center gap-1 p-1.5 shadow-xl" role="toolbar" aria-label="Table tools">
            <Tb t="select" label="Select and pan (V)" icon={MousePointer2} />
            <Tb t="ruler" label="Measure distance (R)" icon={Ruler} />
            <Tb t="ping" label="Ping a spot (P)" icon={Crosshair} />
            <Tb t="draw" label="Freehand draw (D)" icon={Pen} />
            <span className="w-px h-6 bg-line mx-1" aria-hidden />
            <Tb t="cone" label="Cone template (C)" icon={Triangle} />
            <Tb t="circle" label="Circle template (O)" icon={Circle} />
            <Tb t="cube" label="Cube template (Q)" icon={Square} />
            <Tb t="line" label="Line template (L)" icon={Minus} />
            {gm && (
              <>
                <span className="w-px h-6 bg-line mx-1" aria-hidden />
                <Tb t="fog-brush" label="Fog brush (B)" icon={Paintbrush} />
                <Tb t="fog-rect" label="Fog rectangle" icon={BoxSelect} />
                <Tb t="fog-circle" label="Fog circle" icon={CircleDashed} />
                <Tb t="fog-poly" label="Fog polygon (double-click to close)" icon={Pentagon} />
                <button className={iconBtn} onClick={() => setFogMode(m => (m === 'reveal' ? 'hide' : 'reveal'))}
                  aria-label={`Fog mode: ${fogMode === 'reveal' ? 'reveal' : 'hide again'}`} title={fogMode === 'reveal' ? 'Painting reveals the map' : 'Painting covers the map again'}>
                  {fogMode === 'reveal' ? <Eye size={17} /> : <EyeOff size={17} />}
                </button>
                <button className={iconBtn} aria-label="Reveal the whole map" title="Reveal the whole map" onClick={() => live.fogReset(scene.id, true)}><Sparkles size={16} /></button>
                <button className={iconBtn} aria-label="Cover the whole map" title="Cover the whole map" onClick={() => live.fogReset(scene.id, false)}><Moon size={16} /></button>
                <span className="w-px h-6 bg-line mx-1" aria-hidden />
                <button className={iconBtn} aria-label="Clear freehand drawings" title="Clear drawings" onClick={() => live.clearDrawings(scene.id)}><Eraser size={16} /></button>
                <button className={iconBtn} aria-label="Scene settings" title="Scene settings" onClick={() => setSettings(true)}><Settings2 size={16} /></button>
                <button className={iconBtn} aria-label="Layers" aria-pressed={layersOpen} title="Layers" onClick={() => setLayersOpen(o => !o)}><Layers size={16} /></button>
              </>
            )}
          </div>
        </div>
      </div>

      {gm && settings && scene && (
        <SceneSettings scene={scene} onClose={() => setSettings(false)} onCalibrate={() => setTool('calibrate')}
          onDeleted={async () => { if (campaignId) { await api.deleteScene(campaignId, scene.id); useStore.getState().setScene(null); } }} />
      )}
    </div>
  );
}

/** GM's scene control: pick the scene on screen, show it to players, add scenes. Floats over the map. */
function SceneBar({ floating = false }: { floating?: boolean }) {
  const scenes = useStore(s => s.scenes);
  const activeSceneId = useStore(s => s.activeSceneId);
  const scene = useStore(s => s.scene);
  const campaignId = useStore(s => s.campaign?.id) ?? null;
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (!campaignId || !name.trim()) return;
    setBusy(true);
    try {
      const s = await api.createScene(campaignId, { name: name.trim() });
      setName('');
      live.viewScene(s.id);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="group" aria-label="Scenes"
      className={floating ? 'panel flex items-center gap-1.5 p-1.5 shadow-xl' : 'flex flex-wrap items-center gap-2 px-3 py-2 border-t border-line-soft bg-[#0f0d0b]'}>
      <select className="input py-1 w-44 text-sm" value={scene?.id ?? ''} disabled={scenes.length === 0}
        onChange={e => live.viewScene(Number(e.target.value))} aria-label="Scene on screen">
        {scenes.length === 0 && <option value="">No scenes yet</option>}
        {scenes.map(s => <option key={s.id} value={s.id}>{s.name}{s.id === activeSceneId ? ' · live' : ''}</option>)}
      </select>
      {scene && scene.id !== activeSceneId && (
        <button className="btn btn-sm btn-gold" onClick={() => live.activateScene(scene.id)} title="Show this scene to players">Show to players</button>
      )}
      <form className="flex gap-1" onSubmit={e => { e.preventDefault(); void create(); }}>
        <input className="input w-32 py-1 text-sm" placeholder="New scene" value={name} onChange={e => setName(e.target.value)} aria-label="New scene name" maxLength={60} />
        <button className="btn btn-sm" type="submit" disabled={!name.trim() || busy} aria-label="Add scene"><Plus size={14} /></button>
      </form>
    </div>
  );
}
