// The VTT workspace: toolbar, battlemap canvas, floating initiative, scene bar (GM).
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Circle, Crosshair, Eraser, Eye, EyeOff, Layers, Minus, MousePointer2, Paintbrush, Pen, Pentagon,
  Plus, Ruler, Scan, Award, Settings2, Square, Trash2, Triangle, BoxSelect, CircleDashed, Sun, Moon, Map as MapIcon,
} from '../ui/icons';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import { api } from '../lib/api';
import MapCanvas, { FOG_TOOLS, type DropPayload, type Tool } from '../vtt/MapCanvas';
import TokenMenu from '../vtt/TokenMenu';
import Initiative from '../vtt/Initiative';
import SceneSettings from '../vtt/SceneSettings';
import { useCreateScene } from '../vtt/useCreateScene';
import { XpAwardDialog } from '../components/XpAwardDialog';
import { snapTopLeft } from '../vtt/geometry';
import { Box, Button, Chip, ColorPicker, Column, Divider, EmptyState, Floating, Dropdown, Input, Overlay, Row, Toolbar, promptDialog } from '../ui';
import type { IconComponent } from '../ui/icons';
import { DRAW_COLORS, defaultDrawColor, isDrawColor } from '../../../shared/drawColors';
import type { MonsterDef, Token } from '../../../shared/types';

const SIZE_FOR: Record<string, 1 | 2 | 3> = { tiny: 1, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 3 };

// The drawing colour is remembered per player name on this device.
const drawColorKey = (name: string) => `grimoire.drawColor.${name}`;
function loadDrawColor(name: string, gm: boolean): string {
  try {
    const saved = localStorage.getItem(drawColorKey(name));
    if (isDrawColor(saved)) return saved;
  } catch { /* storage blocked: fall through */ }
  return defaultDrawColor(gm);
}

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
  const [drawColor, setDrawColor] = useState(() => loadDrawColor(identity.name, gm));
  const chooseDrawColor = (c: string) => {
    setDrawColor(c);
    try { localStorage.setItem(drawColorKey(identity.name), c); } catch { /* not remembered; still used this session */ }
  };

  // GMs see the active scene by default; players receive it automatically. Not while another scene is being opened.
  const pendingSceneId = useStore(s => s.pendingSceneId);
  useEffect(() => {
    if (gm && activeSceneId && !scene && pendingSceneId === null) live.viewScene(activeSceneId);
  }, [gm, activeSceneId, scene, pendingSceneId]);

  useEffect(() => {
    if (!campaignId) return;
    // Token lookup, not an offer list: every seed monster (no campaign: unfiltered by ruleset) plus this campaign's
    // custom ones, so a token placed before a ruleset switch keeps its stat block.
    Promise.all([api.monsters(null), api.monsters(campaignId)])
      .then(([seed, mine]) => setMonsters(new Map([...seed, ...mine].map(m => [m.id, m])))).catch(() => undefined);
  }, [campaignId]);

  // Tool shortcuts (GM and players alike) — ignored while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Dropdown triggers are buttons with role=combobox; they consume typeahead and keys like native selects.
      // The colour picker's swatches (radiogroup) own their arrows, Enter, Space and Escape.
      if ((e.target as HTMLElement).closest('input,textarea,select,[role=combobox],[role=radiogroup]')) return;
      const map: Record<string, Tool> = { v: 'select', r: 'ruler', p: 'ping', d: 'draw', c: 'cone', o: 'circle', q: 'cube', l: 'line', e: 'erase', b: 'fog-brush' };
      const t = map[e.key.toLowerCase()];
      if (t && (gm || !FOG_TOOLS.includes(t))) setTool(t);
      if (e.key === 'Delete' && selected.length && scene) {
        // Tokens are GM-only to delete; drawings follow drawing:remove (GM, or the author of a non-GM-only drawing).
        for (const id of selected) {
          const d = scene.drawings.find(x => x.id === id);
          if (d) { if (gm || (d.author === identity.name && !d.gmOnly)) live.removeDrawing(scene.id, id); }
          else if (gm) live.removeToken(scene.id, id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [gm, selected, scene, identity.name]);

  const selectedTokens = useMemo(() => (scene?.tokens ?? []).filter(t => selected.includes(t.id)), [scene, selected]);
  const turnId = combat.active ? combat.entries[combat.turn]?.tokenId ?? null : null;

  if (!scene) {
    return (
      <Box pad="2xl">
        <EmptyState icon={<MapIcon size="lg" />} title={gm ? 'No scene is on screen' : 'Waiting for the GM to open a scene'}>
          {gm && scenes.length === 0 ? 'Create a scene from the bar below.' : gm ? 'Pick a scene from the bar below.' : 'The table will appear here as soon as a map is shown.'}
        </EmptyState>
        {gm && <SceneBar />}
      </Box>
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

  const calibrate = async (px: number) => {
    const raw = await promptDialog({
      title: 'Set the grid scale',
      label: 'Length of the line in feet',
      hint: `The line you drew is ${Math.round(px)} map pixels long.`,
      defaultValue: '30',
      inputMode: 'decimal',
      confirmLabel: 'Set scale',
      validate: v => (Number(v) > 0 ? null : 'Enter a distance greater than 0 feet.'),
    });
    if (raw === null) return;
    const feet = Number(raw);
    const cells = feet / scene.ftPerCell;
    const grid = Math.max(20, Math.min(200, Math.round(px / cells)));
    live.updateScene(scene.id, { gridPx: grid });
    setTool('select');
    showToast(`Cell size set to ${grid}px (${scene.ftPerCell} ft per cell).`);
  };

  const Tb = ({ t, label, icon: Icon }: { t: Tool; label: string; icon: IconComponent }) => (
    <Button variant="ghost" icon key={t} onClick={() => setTool(t)} aria-pressed={tool === t} aria-label={label} title={label} selected={tool === t}>
      <Icon size="md" />
    </Button>
  );

  return (
    <Box height="full" column minHeight0>
      <Box grow relative>
        <MapCanvas
          scene={scene}
          gm={gm}
          me={{ name: identity.name, characterId: identity.characterId }}
          tool={tool}
          fogMode={fogMode}
          drawColor={drawColor}
          selected={selected}
          onSelect={setSelected}
          turnTokenId={turnId}
          onTokenMenu={(id, x, y) => setMenu({ id, x, y })}
          onCalibrated={calibrate}
          onDropToken={placeToken}
        />
        <Overlay placement="top-left">
          <Initiative gm={gm} selectedTokens={selectedTokens} monsters={monsters} collapsed={!initOpen} onToggle={() => setInitOpen(o => !o)} />
        </Overlay>
        {gm && (
          <Overlay placement="top-right">
            <SceneBar floating />
          </Overlay>
        )}
        {gm && menu && scene.tokens.some(t => t.id === menu.id) && (
          <TokenMenu sceneId={scene.id} token={scene.tokens.find(t => t.id === menu.id)!} x={menu.x} y={menu.y} onClose={() => setMenu(null)} />
        )}

        <Overlay placement="bottom">
          <Column gap="sm" align="center">
            {gm && layersOpen && (
              <Floating role="group" aria-label="Layers">
                <Row wrap justify="center" gap="xs">
                  {(['map', 'grid', 'secret', 'tokens', 'fog'] as const).map(l => (
                    <Chip key={l} as="button" tone={scene.layers[l] ? 'gold' : 'muted'} aria-pressed={scene.layers[l]} className="capitalize"
                      onClick={() => live.updateScene(scene.id, { layers: { ...scene.layers, [l]: !scene.layers[l] } })}>{l}</Chip>
                  ))}
                </Row>
              </Floating>
            )}
            <Floating role="toolbar" aria-label="Table tools">
              <Row wrap justify="center" gap="xs">
                <Tb t="select" label="Select and pan (V)" icon={MousePointer2} />
                <Tb t="ruler" label="Measure distance (R)" icon={Ruler} />
                <Tb t="ping" label="Ping a spot (P)" icon={Crosshair} />
                <Divider />
                <Tb t="draw" label="Freehand draw (D)" icon={Pen} />
                <Tb t="cone" label="Cone template (C)" icon={Triangle} />
                <Tb t="circle" label="Circle template (O)" icon={Circle} />
                <Tb t="cube" label="Cube template (Q)" icon={Square} />
                <Tb t="line" label="Line template (L)" icon={Minus} />
                <Tb t="erase" label="Erase a drawing (E)" icon={Eraser} />
                <ColorPicker label="Drawing color" options={DRAW_COLORS} value={drawColor} onChange={chooseDrawColor} />
                {gm && (
                  <>
                    <Divider />
                    <Tb t="fog-brush" label="Fog brush (B)" icon={Paintbrush} />
                    <Tb t="fog-rect" label="Fog rectangle" icon={BoxSelect} />
                    <Tb t="fog-circle" label="Fog circle" icon={CircleDashed} />
                    <Tb t="fog-poly" label="Fog polygon (double-click to close)" icon={Pentagon} />
                    <Button variant="ghost" icon onClick={() => setFogMode(m => (m === 'reveal' ? 'hide' : 'reveal'))}
                      aria-label={`Fog mode: ${fogMode === 'reveal' ? 'reveal' : 'hide again'}`} title={fogMode === 'reveal' ? 'Painting reveals the map' : 'Painting covers the map again'}>
                      {fogMode === 'reveal' ? <Eye size="md" /> : <EyeOff size="md" />}
                    </Button>
                    <Button variant="ghost" icon aria-label="Reveal the whole map" title="Reveal the whole map" onClick={() => live.fogReset(scene.id, true)}><Sun size="md" /></Button>
                    <Button variant="ghost" icon aria-label="Cover the whole map" title="Cover the whole map" onClick={() => live.fogReset(scene.id, false)}><Moon size="md" /></Button>
                    <Divider />
                    <Button variant="ghost" icon aria-label="Clear all drawings" title="Clear all drawings" onClick={() => live.clearDrawings(scene.id)}><Trash2 size="md" /></Button>
                    <Button variant="ghost" icon aria-label="Scene settings" title="Scene settings" onClick={() => setSettings(true)}><Settings2 size="md" /></Button>
                    <Button variant="ghost" icon aria-label="Layers" aria-pressed={layersOpen} title="Layers" onClick={() => setLayersOpen(o => !o)}><Layers size="md" /></Button>
                  </>
                )}
              </Row>
            </Floating>
          </Column>
        </Overlay>
      </Box>

      {gm && settings && scene && (
        <SceneSettings scene={scene} onClose={() => setSettings(false)} onCalibrate={() => setTool('calibrate')} />
      )}
    </Box>
  );
}

/** GM's scene control: pick the scene on screen, show it to players, add scenes, award XP. Floats over the map. */
function SceneBar({ floating = false }: { floating?: boolean }) {
  const scenes = useStore(s => s.scenes);
  const activeSceneId = useStore(s => s.activeSceneId);
  const scene = useStore(s => s.scene);
  const [name, setName] = useState('');
  const { create: createScene, busy } = useCreateScene();
  const [xpOpen, setXpOpen] = useState(false);

  const create = async () => {
    if (await createScene(name)) setName('');
  };

  const controls = (
    <>
    {scene && scene.id !== activeSceneId && (
        <Button variant="primary" size="sm" onClick={() => live.activateScene(scene.id)} title="Show this scene to players">Show to players</Button>
      )}
      <Dropdown width="44" size="sm" value={scene?.id} disabled={scenes.length === 0} placeholder={scenes.length ? 'Choose a scene' : 'No scenes yet'}
        onChange={id => live.viewScene(id)} aria-label="Scene on screen"
        options={scenes.map(s => ({ value: s.id, label: `${s.name}${s.id === activeSceneId ? ' · live' : ''}` }))} />
      <Row as="form" gap="xs" align="stretch" onSubmit={e => { e.preventDefault(); void create(); }}>
        <Input width="32" size="sm" placeholder="New scene" value={name} onChange={e => setName(e.target.value)} aria-label="New scene name" maxLength={60} />
        <Button size="sm" type="submit" disabled={!name.trim() || busy} aria-label="Add scene"><Plus size="sm" /></Button>
      </Row>
      {/* SceneBar renders for the GM only, so players never see this. */}
      <Button size="sm" onClick={() => setXpOpen(true)} aria-label="Award XP" title="Award XP to characters"><Award size="sm" /> XP</Button>
      {/* Portalled: the floating bar sits in a z-20 overlay, which would cap the dialog's stacking. */}
      {xpOpen && createPortal(<XpAwardDialog onClose={() => setXpOpen(false)} />, document.body)}
    </>
  );
  if (floating) return <Floating role="group" aria-label="Scenes"><Row gap="xs">{controls}</Row></Floating>;
  return <Toolbar variant="strip" role="group" aria-label="Scenes">{controls}</Toolbar>;
}
