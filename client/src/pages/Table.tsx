// The VTT workspace: toolbar, battlemap canvas, turn tracker.
import { useEffect, useMemo, useState } from 'react';
import {
  Circle, Crosshair, Eraser, Eye, EyeOff, Layers, Minus, MousePointer2, Paintbrush, Pen, Pentagon,
  Ruler, Scan, Award, Square, Trash2, Triangle, BoxSelect, CircleDashed, Sun, Moon, Map as MapIcon, BrickWall, DoorOpen,
} from '../ui/icons';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import { api } from '../lib/api';
import MapCanvas, { FOG_TOOLS, type DropPayload, type Tool } from '../vtt/MapCanvas';
import Initiative from '../vtt/Initiative';
import SceneSettings from '../vtt/SceneSettings';
import ScenePicker from '../vtt/ScenePicker';
import { XpAwardDialog } from '../components/XpAwardDialog';
import { calibrateGrid, snapTopLeft } from '../vtt/geometry';
import { Box, Button, Card, ColorPicker, Column, Divider, EmptyState, Floating, Overlay, P, Row, promptDialog } from '../ui';
import type { IconComponent } from '../ui/icons';
import { DRAW_COLORS, defaultDrawColor, isDrawColor } from '../../../shared/drawColors';
import { isDown } from '../../../shared/initiative';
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

/** A tool of the bottom toolbar. Outside Table: defined in its render it would be a new component each time, and the button
 *  would be replaced and lose the focus. */
function Tb({ t, label, icon: Icon, tool, setTool }: { t: Tool; label: string; icon: IconComponent; tool: Tool; setTool: (t: Tool) => void }) {
  return (
    <Button variant="ghost" icon onClick={() => setTool(t)} title={label} selected={tool === t} aria-pressed={tool === t}>
      <Icon size="md" />
    </Button>
  );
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
  const [settings, setSettings] = useState(false);
  const [xpOpen, setXpOpen] = useState(false);
  const [initOpen, setInitOpen] = useState(true);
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
      // Dropdown triggers (data-combobox) consume typeahead and keys like native selects.
      // Radio groups (data-radiogroup), such as the colour picker's swatches, own their arrows, Enter, Space and Escape.
      if ((e.target as HTMLElement).closest('input,textarea,select,[data-combobox],[data-radiogroup]')) return;
      if (e.key === 'Escape') setTool(t => (t === 'calibrate' ? 'select' : t));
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
  // Everyone acting in the turn that is up, but those already down.
  const turnTokenIds = useMemo(() => {
    const up = new Set(combat.turns.find(t => t.id === combat.current)?.members.map(m => m.tokenId));
    return new Set((scene?.tokens ?? []).filter(t => up.has(t.id) && !isDown(t)).map(t => t.id));
  }, [combat, scene?.tokens]);

  const xpDialog = gm && xpOpen && <XpAwardDialog onClose={() => setXpOpen(false)} />;

  if (!scene) {
    return (
      <Box pad="2xl">
        <EmptyState icon={<MapIcon size="lg" />} title={gm ? 'No scene is on screen' : 'Waiting for the GM to open a scene'}>
          {gm && scenes.length === 0 ? 'Create a scene below.' : gm ? 'Pick a scene below.' : 'The table will appear here as soon as a map is shown.'}
        </EmptyState>
        {gm && (
          <Card className="mt-3">
            <ScenePicker />
            <Button size="sm" className="mt-3" onClick={() => setXpOpen(true)}><Award size="sm" /> Award XP</Button>
          </Card>
        )}
        {xpDialog}
      </Box>
    );
  }

  // The scene button tells the GM when the players are not on the scene shown here.
  const onLive = scene.id === activeSceneId;
  const liveName = scenes.find(s => s.id === activeSceneId)?.name;
  const sceneLabel = `Layers and scene settings. ${onLive ? 'Players see this scene.' : liveName ? `Players are on ${liveName}, not this scene.` : 'Players see no scene.'}`;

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

  const calibrate = async (corner: { x: number; y: number }, px: number) => {
    const raw = await promptDialog({
      title: 'Set the grid scale',
      label: 'Length of the line in feet',
      hint: `The line you drew is ${Math.round(px)} map pixels long. The grid will line up with its first point.`,
      defaultValue: '30',
      inputMode: 'decimal',
      confirmLabel: 'Set scale',
      validate: v => (Number(v) > 0 ? null : 'Enter a distance greater than 0 feet.'),
    });
    if (raw === null) return;
    const grid = calibrateGrid(scene, corner, px, Number(raw));
    live.updateScene(scene.id, grid);
    setTool('select');
    showToast(`Grid lined up with your first click: ${grid.gridPx}px cells (${scene.ftPerCell} ft per cell).`);
  };

  const tools = { tool, setTool };

  return (
    <Box column minHeight0 className="h-full">
      <Box grow className="relative">
        <MapCanvas
          scene={scene}
          gm={gm}
          me={{ name: identity.name, characterId: identity.characterId }}
          tool={tool}
          fogMode={fogMode}
          drawColor={drawColor}
          selected={selected}
          onSelect={setSelected}
          turnTokenIds={turnTokenIds}
          onCalibrated={calibrate}
          onDropToken={placeToken}
        />
        <Overlay placement="top">
          <Initiative gm={gm} selectedTokens={selectedTokens} monsters={monsters} collapsed={!initOpen} onToggle={() => setInitOpen(o => !o)} />
        </Overlay>

        <Overlay placement="bottom">
          {/* The GM's toolbar is wide enough to reach the dice button in the corner (56px), so it starts beside it. */}
          <Column gap="sm" align="center" className={gm ? 'pl-16' : undefined}>
            {gm && tool === 'calibrate' && (
              <Floating>
                <Row wrap justify="center">
                  <P as="span" role="status" className="max-w-prose">{scene.gridType === 'hex'
                    ? 'Click the left corner of a hex, then the same corner of a hex straight above or below it. Count the distance from hex to hex.'
                    : 'Click a grid corner, then a second corner a known distance away along the same line.'}</P>
                  <Button size="sm" onClick={() => setTool('select')}>Cancel</Button>
                </Row>
              </Floating>
            )}
            <Floating>
              <Row wrap justify="center" gap="xs" className={gm ? 'gap-x-0.5' : undefined}>
                <Tb {...tools} t="select" label="Select and pan (V)" icon={MousePointer2} />
                <Tb {...tools} t="ruler" label="Measure distance (R)" icon={Ruler} />
                <Tb {...tools} t="ping" label="Ping a spot (P)" icon={Crosshair} />
                <Divider />
                <Tb {...tools} t="draw" label="Freehand draw (D)" icon={Pen} />
                <Tb {...tools} t="cone" label="Cone template (C)" icon={Triangle} />
                <Tb {...tools} t="circle" label="Circle template (O)" icon={Circle} />
                <Tb {...tools} t="cube" label="Cube template (Q)" icon={Square} />
                <Tb {...tools} t="line" label="Line template (L)" icon={Minus} />
                <Tb {...tools} t="erase" label="Erase a drawing (E)" icon={Eraser} />
                <ColorPicker label="Drawing color" options={DRAW_COLORS} value={drawColor} onChange={chooseDrawColor} />
                {gm && (
                  <>
                    <Divider />
                    <Tb {...tools} t="fog-brush" label="Fog brush (B)" icon={Paintbrush} />
                    <Tb {...tools} t="fog-rect" label="Fog rectangle" icon={BoxSelect} />
                    <Tb {...tools} t="fog-circle" label="Fog circle" icon={CircleDashed} />
                    <Tb {...tools} t="fog-poly" label="Fog polygon (double-click to close)" icon={Pentagon} />
                    <Button variant="ghost" icon onClick={() => setFogMode(m => (m === 'reveal' ? 'hide' : 'reveal'))}
 title={fogMode === 'reveal' ? 'Painting reveals the map' : 'Painting covers the map again'}>
                      {fogMode === 'reveal' ? <Eye size="md" /> : <EyeOff size="md" />}
                    </Button>
                    <Button variant="ghost" icon title="Reveal the whole map" onClick={() => live.fogReset(scene.id, true)}><Sun size="md" /></Button>
                    <Button variant="ghost" icon title="Cover the whole map" onClick={() => live.fogReset(scene.id, false)}><Moon size="md" /></Button>
                    <Divider />
                    <Tb {...tools} t="wall" label="Draw walls: click each corner; double-click, Esc or right-click ends. Erase removes one." icon={BrickWall} />
                    <Tb {...tools} t="door" label="Draw doors: click to open or close one with the select tool. Erasing one between two walls closes the gap with a wall." icon={DoorOpen} />
                    <Divider />
                    <Button variant="ghost" icon title="Clear all drawings" onClick={() => live.clearDrawings(scene.id)}><Trash2 size="md" /></Button>
                    <Button variant="ghost" icon className="relative" title={sceneLabel} aria-label={sceneLabel} aria-haspopup="dialog" onClick={() => setSettings(true)}>
                      <Layers size="md" />
                      {!onLive && <span className="absolute top-0 right-0 grid h-4 w-4 place-items-center rounded-full bg-gold text-ink"><EyeOff width={10} height={10} /></span>}
                    </Button>
                    <Button variant="ghost" icon title="Award XP to characters" aria-label="Award XP to characters" onClick={() => setXpOpen(true)}><Award size="md" /></Button>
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
      {xpDialog}
    </Box>
  );
}
