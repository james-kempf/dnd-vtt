// The battlemap. Five Konva layers, bottom to top: map image, grid, drawings, tokens, fog;
// a sixth overlay holds in-progress previews and pings so they show above the fog.
// Fog is erased with destination-out, so a player's screen really lacks the hidden map.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Stage, Layer, Image as KImage, Rect, Line, Circle, Group, Text, Shape } from 'react-konva';
import Konva from 'konva';
import useImage from 'use-image';
import type { Drawing, FogOp, Scene, Token } from '../../../shared/types';
import { legacyDrawColor } from '../../../shared/drawColors';
import { live } from '../lib/socket';
import { useStore } from '../lib/store';
import { bus } from '../lib/bus';
import { distanceFeet, feetToPx, hexGeom, hexPoints, snapTopLeft } from './geometry';

export type Tool =
  | 'select' | 'ruler' | 'ping' | 'draw' | 'cone' | 'circle' | 'cube' | 'line' | 'erase' | 'calibrate'
  | 'fog-brush' | 'fog-rect' | 'fog-circle' | 'fog-poly';

export const FOG_TOOLS: Tool[] = ['fog-brush', 'fog-rect', 'fog-circle', 'fog-poly'];

interface Props {
  scene: Scene;
  gm: boolean;
  me: { name: string; characterId: number | null };
  tool: Tool;
  fogMode: 'reveal' | 'hide';
  /** Colour for new drawings and their previews (#rrggbb). Without one, the pre-picker colour for the role. */
  drawColor?: string;
  selected: string[];
  onSelect: (ids: string[]) => void;
  turnTokenId: string | null;
  onTokenMenu: (id: string, x: number, y: number) => void;
  onCalibrated: (px: number) => void;
  onZoomChange?: (scale: number) => void;
  onDropToken: (payload: DropPayload, at: P) => void;
}

export interface DropPayload { kind: 'pc' | 'monster' | 'npc'; refId: string | null; name: string; portrait: string | null; size: 1 | 2 | 3; hp: number | null; maxHp: number | null }

type Preview =
  | { kind: 'ruler'; a: P; b: P }
  | { kind: 'draw'; points: number[] }
  | { kind: 'cone' | 'circle' | 'cube' | 'line'; a: P; b: P }
  | { kind: 'fog-stroke'; points: number[] }
  | { kind: 'fog-rect' | 'fog-circle'; a: P; b: P };
type P = { x: number; y: number };

const FOG_COLOR = '#07060a';

/** Cube from raw corner a toward drag point b; only the side is snapped to 5 ft steps. */
function cubeRect(scene: Scene, a: P, b: P): { x: number; y: number; side: number } | null {
  const s = feetToPx(scene, 5);
  const dx = b.x - a.x, dy = b.y - a.y;
  const extent = Math.max(Math.abs(dx), Math.abs(dy));
  if (extent < s / 2) return null;
  const side = Math.max(s, Math.round(extent / s) * s);
  return { x: dx < 0 ? a.x - side : a.x, y: dy < 0 ? a.y - side : a.y, side };
}
const RING: Record<Token['faction'], string> = { ally: '#5fb486', enemy: '#d35a52', neutral: '#d1ad63' };
/**
 * Token decorations as fractions of the token diameter D (= size × gridPx), so a token looks the same
 * at any grid size, map resolution and token size; zoom is already uniform via the Stage transform.
 */
const TOKEN = {
  ringW: 0.05,                                   // faction ring stroke; outer edge sits flush with the token edge
  hiddenDash: [0.09, 0.06],                      // hidden/secret ring dash
  selGap: 0.03, selW: 0.03, selDash: [0.06, 0.045],
  turnGap: 0.09, turnW: 0.06, turnBlur: 0.23,
  // HP bar: x 0.25–0.75D, y 0.79–0.88D; rounded end + stroke reach ≈0.445D from centre, inside the faction ring.
  barInset: 0.25, barH: 0.09, barBottom: 0.12, barStroke: 0.015,
  // Condition badges: pills centred on an arc at 0.49D (on the faction ring), drawn over the rings so they can be
  // large enough to read. Slots fill counter-clockwise from the right (32°), so 1–2 badges stay top-right and
  // leave the top-centre clear. Every pill stays above the initials' text box (bottom ≤ -0.177D < -D/6);
  // neighbours clear each other by ≥0.03D vertically (32°/68°) or ≥0.04D horizontally (68°/112°).
  // Width fits the widest 3-letter bold caps ("CON"/"GRA" ≈ 2.22em = 0.26D) without wrapping.
  badgeArcR: 0.49, badgeAngles: [32, 68, 112, 148] /* degrees */, badgeW: 0.31, badgeH: 0.15, badgeFont: 0.115, badgeStroke: 0.015,
  nameFont: 0.15, nameGap: 0.14 /* turnGap + turnW/2 + 0.02: label clears the turn ring */, nameOverhang: 0.5, nameBlur: 0.04,
} as const;

export default function MapCanvas(props: Props) {
  const { scene, gm, me, tool, fogMode, selected, onSelect, turnTokenId, onTokenMenu, onCalibrated, onZoomChange, onDropToken } = props;
  const drawColor = props.drawColor ?? legacyDrawColor(gm);
  const wrap = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const [size, setSize] = useState({ w: 0, h: 0 }); // 0 until the container is measured
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const [preview, setPreview] = useState<Preview | null>(null);
  const [poly, setPoly] = useState<number[]>([]);
  const [calib, setCalib] = useState<P[]>([]);
  const [pings, setPings] = useState<{ key: string; x: number; y: number }[]>([]);
  const lastMove = useRef(0);
  const [mapImg] = useImage(scene.mapUrl ?? '');
  const layers = scene.layers;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Centre and fit the map once per scene (and when its image arrives), after the container has been measured.
  // Pan and zoom made afterwards are kept across window resizes.
  const fitKey = `${scene.id}:${scene.mapUrl}:${scene.mapWidth}x${scene.mapHeight}`;
  const fittedKey = useRef<string | null>(null);
  useEffect(() => {
    if (!size.w || !size.h || fittedKey.current === fitKey) return;
    fittedKey.current = fitKey;
    const s = Math.min(size.w / scene.mapWidth, size.h / scene.mapHeight, 1) * 0.96;
    const scale = Number.isFinite(s) && s > 0 ? s : 1;
    setView({ scale, x: (size.w - scene.mapWidth * scale) / 2, y: (size.h - scene.mapHeight * scale) / 2 });
    onZoomChange?.(scale);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, size.w, size.h]);

  useEffect(() => {
    const off = bus.on('ping', (p: { sceneId: number; drawing: Drawing }) => {
      if (p.sceneId !== scene.id) return;
      const key = `${Date.now()}-${Math.random()}`;
      setPings(ps => [...ps, { key, x: p.drawing.points[0], y: p.drawing.points[1] }]);
      setTimeout(() => setPings(ps => ps.filter(q => q.key !== key)), 1700);
    });
    return () => off();
  }, [scene.id]);

  const toMap = (): P | null => {
    const st = stageRef.current;
    return st?.getRelativePointerPosition() ?? null;
  };

  const emitDrawing = (d: Partial<Drawing> & Pick<Drawing, 'kind' | 'points'>) => {
    live.addDrawing(scene.id, { id: '', color: drawColor, gmOnly: false, author: me.name, ...d } as Drawing);
  };

  // ---- pointer handling ------------------------------------------------------------
  const onDown = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    if ('button' in e.evt && e.evt.button === 2) return; // right-click is reserved for the token menu
    const p = toMap();
    if (!p) return;
    const onEmpty = e.target === e.target.getStage() || e.target.name() === 'bg';
    switch (tool) {
      case 'select':
        if (onEmpty) onSelect([]);
        break;
      case 'ruler': setPreview({ kind: 'ruler', a: p, b: p }); break;
      case 'draw': setPreview({ kind: 'draw', points: [p.x, p.y] }); break;
      case 'cone': case 'circle': case 'cube': case 'line':
        setPreview({ kind: tool, a: p, b: p }); break;
      case 'fog-brush': setPreview({ kind: 'fog-stroke', points: [p.x, p.y] }); break;
      case 'fog-rect': case 'fog-circle': setPreview({ kind: tool === 'fog-rect' ? 'fog-rect' : 'fog-circle', a: p, b: p }); break;
      case 'fog-poly': setPoly(pts => [...pts, p.x, p.y]); break;
      case 'erase':
        if (e.target.name() === 'drawing') live.removeDrawing(scene.id, e.target.id());
        break;
      case 'ping': live.addDrawing(scene.id, { id: '', kind: 'ping', points: [p.x, p.y], color: '#e7c98a', gmOnly: false, author: me.name }); break;
      case 'calibrate': {
        const next = [...calib, p];
        if (next.length === 2) {
          const d = Math.hypot(next[1].x - next[0].x, next[1].y - next[0].y);
          setCalib([]);
          onCalibrated(d);
        } else setCalib(next);
        break;
      }
    }
  };

  const onMove = () => {
    const p = toMap();
    if (!p || !preview) return;
    const now = performance.now();
    if (now - lastMove.current < 16) return; // ~60 fps is plenty
    lastMove.current = now;
    setPreview(pv => {
      if (!pv) return pv;
      if (pv.kind === 'draw' || pv.kind === 'fog-stroke') return { ...pv, points: [...pv.points, p.x, p.y] };
      return { ...pv, b: p } as Preview;
    });
  };

  const onUp = () => {
    if (!preview) return;
    const pv = preview;
    setPreview(null);
    const g = scene.gridPx;
    if (pv.kind === 'draw' && pv.points.length >= 4) {
      emitDrawing({ kind: 'freehand', points: pv.points });
    } else if (pv.kind === 'fog-stroke' && pv.points.length >= 4 && gm) {
      live.fogOp(scene.id, { kind: fogMode, shape: { type: 'stroke', points: pv.points, r: g * 0.6 } });
    } else if (pv.kind === 'fog-rect' && gm) {
      const x1 = Math.min(pv.a.x, pv.b.x), x2 = Math.max(pv.a.x, pv.b.x);
      const y1 = Math.min(pv.a.y, pv.b.y), y2 = Math.max(pv.a.y, pv.b.y);
      if (x2 - x1 > 2 && y2 - y1 > 2) live.fogOp(scene.id, { kind: fogMode, shape: { type: 'poly', points: [x1, y1, x2, y1, x2, y2, x1, y2] } });
    } else if (pv.kind === 'fog-circle' && gm) {
      const r = Math.hypot(pv.b.x - pv.a.x, pv.b.y - pv.a.y);
      if (r > 2) live.fogOp(scene.id, { kind: fogMode, shape: { type: 'circle', x: pv.a.x, y: pv.a.y, r } });
    } else if (pv.kind === 'cube') {
      const r = cubeRect(scene, pv.a, pv.b);
      if (r) emitDrawing({ kind: 'cube', points: [r.x, r.y], size: r.side });
    } else if (pv.kind === 'cone' || pv.kind === 'circle' || pv.kind === 'line') {
      const dx = pv.b.x - pv.a.x, dy = pv.b.y - pv.a.y;
      const raw = Math.hypot(dx, dy);
      if (raw < g * 0.5) return;
      const size = Math.max(1, Math.round(raw / g)) * g;
      emitDrawing({
        kind: pv.kind, points: [pv.a.x, pv.a.y], size,
        angle: Math.atan2(dy, dx),
        width: pv.kind === 'line' ? feetToPx(scene, 5) : undefined,
      });
    }
  };

  const finishPoly = () => {
    if (tool === 'fog-poly' && poly.length >= 6 && gm) {
      live.fogOp(scene.id, { kind: fogMode, shape: { type: 'poly', points: poly } });
    }
    setPoly([]);
  };

  // ---- right-drag pan ---------------------------------------------------------------
  // A right press pans the view in every tool, over every target. Below the threshold it stays a plain
  // right click, so the token menu opens on release (contextmenu fires on press on Linux/macOS, on release on Windows).
  const rightPan = useRef<{ sx: number; sy: number; vx: number; vy: number; moved: boolean; menu?: () => void } | null>(null);
  const rightPanMoved = useRef(false); // whether the last right press panned; read by a contextmenu that arrives after release
  const stopRightPan = useRef<(() => void) | null>(null);
  useEffect(() => () => stopRightPan.current?.(), []);

  const onRightDown = (e: React.MouseEvent) => {
    if (e.button !== 2) return;
    stopRightPan.current?.();
    rightPan.current = { sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
    rightPanMoved.current = false;
    // Window listeners keep the pan alive outside the canvas and always end it on release or focus loss.
    const move = (ev: MouseEvent) => {
      const rp = rightPan.current;
      if (!rp) return;
      if (!(ev.buttons & 2)) { end(); return; } // release happened where we could not see it
      const dx = ev.clientX - rp.sx, dy = ev.clientY - rp.sy;
      if (!rp.moved && Math.hypot(dx, dy) < 4) return;
      rp.moved = true;
      setView(v => ({ ...v, x: rp.vx + dx, y: rp.vy + dy }));
    };
    const up = (ev: MouseEvent) => { if (ev.button === 2) end(); };
    const end = () => {
      const rp = rightPan.current;
      rightPan.current = null;
      rightPanMoved.current = !!rp?.moved;
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      window.removeEventListener('blur', end);
      stopRightPan.current = null;
      if (rp && !rp.moved) rp.menu?.();
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    window.addEventListener('blur', end);
    stopRightPan.current = end;
  };

  // Opens a right-click menu only if the right press did not pan: deferred to release while the press is down.
  const requestMenu = (open: () => void) => {
    if (rightPan.current) rightPan.current.menu = open;
    else if (!rightPanMoved.current) open();
  };

  // ---- token drag -----------------------------------------------------------------
  const dragTo = (t: Token, node: Konva.Node) => {
    const now = performance.now();
    if (now - lastMove.current < 60) return;
    lastMove.current = now;
    live.moveToken(scene.id, t.id, Math.round(node.x()), Math.round(node.y()));
  };
  const dragEnd = (t: Token, node: Konva.Node) => {
    const snapped = snapTopLeft(scene, node.x(), node.y(), t.size);
    node.position(snapped);
    live.moveToken(scene.id, t.id, snapped.x, snapped.y);
  };

  // ---- drawing drag -----------------------------------------------------------------
  // Same rule as the server: the GM moves any drawing, a player only their own non-GM-only ones.
  const canMoveDrawing = (d: Drawing) => gm || (d.author === me.name && !d.gmOnly);
  // The node's x,y is the drawing's anchor (points[0], points[1]); drawings are placed freely, so no grid snap on drop.
  const dragDrawingTo = (d: Drawing, node: Konva.Node, final = false) => {
    const now = performance.now();
    if (!final && now - lastMove.current < 60) return;
    lastMove.current = now;
    live.moveDrawing(scene.id, d.id, Math.round(node.x()), Math.round(node.y()));
  };

  // Click-to-select, shared by tokens and drawings: shift-click toggles for the GM, a plain click selects just this one.
  const clickSelect = (id: string, evt: Konva.KonvaEventObject<MouseEvent>) => {
    if (tool !== 'select') return;
    if (gm && 'button' in evt.evt && evt.evt.button === 2) return;
    if (gm && 'shiftKey' in evt.evt && evt.evt.shiftKey) onSelect(selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id]);
    else onSelect([id]);
  };

  // ---- render helpers ---------------------------------------------------------------
  const visibleTokens = useMemo(() => {
    return scene.tokens
      .filter(t => layers.tokens && (gm || (!t.hidden && t.layer !== 'secret')))
      .filter(t => gm || t.layer !== 'secret')
      .map(t => t);
  }, [scene.tokens, layers.tokens, gm]);

  const drawings = scene.drawings.filter(d => d.kind !== 'ping');
  const stageDraggable = tool === 'select';
  const cursor = tool === 'select' ? 'default' : 'crosshair';

  return (
    <div ref={wrap} className="relative w-full h-full overflow-hidden bg-[#080706]" style={{ cursor }}
      onContextMenu={e => e.preventDefault()}
      onMouseDown={onRightDown}
      onDragOver={e => { if (gm) e.preventDefault(); }}
      onDrop={(e) => {
        if (!gm) return;
        e.preventDefault();
        const raw = e.dataTransfer.getData('application/x-grimoire');
        if (!raw) return;
        const rect = wrap.current!.getBoundingClientRect();
        const at = { x: (e.clientX - rect.left - view.x) / view.scale, y: (e.clientY - rect.top - view.y) / view.scale };
        onDropToken(JSON.parse(raw) as DropPayload, at);
      }}>
      <Stage
        ref={stageRef}
        width={size.w}
        height={size.h}
        scaleX={view.scale}
        scaleY={view.scale}
        x={view.x}
        y={view.y}
        draggable={stageDraggable}
        // Konva bubbles child token dragmove/dragend up to the Stage; only the Stage's own drag may move the view.
        onDragMove={e => { if (e.target === e.target.getStage()) setView(v => ({ ...v, x: e.target.x(), y: e.target.y() })); }}
        onDragEnd={e => { if (e.target === e.target.getStage()) setView(v => ({ ...v, x: e.target.x(), y: e.target.y() })); }}
        onWheel={(e) => {
          e.evt.preventDefault();
          const st = stageRef.current;
          if (!st) return;
          const oldScale = view.scale;
          const pointer = st.getPointerPosition();
          if (!pointer) return;
          const dir = e.evt.deltaY > 0 ? -1 : 1;
          const next = Math.min(4, Math.max(0.15, oldScale * (dir > 0 ? 1.1 : 1 / 1.1)));
          const mp = { x: (pointer.x - view.x) / oldScale, y: (pointer.y - view.y) / oldScale };
          setView({ scale: next, x: pointer.x - mp.x * next, y: pointer.y - mp.y * next });
          onZoomChange?.(next);
        }}
        onMouseDown={onDown}
        onTouchStart={onDown}
        onMouseMove={onMove}
        onTouchMove={onMove}
        onMouseUp={onUp}
        onTouchEnd={onUp}
        onDblClick={finishPoly}
      >
        {/* 1. Map image */}
        <Layer listening={tool === 'select'}>
          {layers.map && (
            <>
              <Rect name="bg" x={0} y={0} width={scene.mapWidth} height={scene.mapHeight} fill="#15120e" />
              {mapImg && <KImage name="bg" image={mapImg} x={0} y={0} width={scene.mapWidth} height={scene.mapHeight} />}
            </>
          )}
        </Layer>

        {/* 2. Grid */}
        <Layer listening={false}>
          {layers.grid && <GridShape scene={scene} />}
        </Layer>

        {/* 3. Drawings (under tokens) */}
        {/* Hit-testable only while erasing or selecting, so drawings never swallow clicks meant for other tools. */}
        <Layer listening={tool === 'erase' || tool === 'select'}>
          {drawings.map(d => {
            const canDrag = tool === 'select' && canMoveDrawing(d);
            const ax = d.points[0] ?? 0, ay = d.points[1] ?? 0;
            return (
              // x/y and offset both sit on the anchor, so shapes keep their absolute points and a drag moves x/y like a token.
              <Group key={d.id} x={ax} y={ay} offsetX={ax} offsetY={ay}
                draggable={canDrag}
                // Stop the press from bubbling to the draggable Stage, which would otherwise pan the map with the drawing.
                onMouseDown={(e) => { if (canDrag) e.cancelBubble = true; }}
                onTouchStart={(e) => { if (canDrag) e.cancelBubble = true; }}
                onDragMove={e => dragDrawingTo(d, e.target)}
                onDragEnd={e => dragDrawingTo(d, e.target, true)}
                onClick={e => clickSelect(d.id, e)}
                onMouseEnter={(e) => { const s = e.target.getStage(); if (s && canDrag) s.container().style.cursor = 'grab'; }}
                onMouseLeave={(e) => { const s = e.target.getStage(); if (s) s.container().style.cursor = ''; }}
              >
                <DrawingNode d={d} selected={selected.includes(d.id)} />
              </Group>
            );
          })}
        </Layer>

        {/* 4. Tokens */}
        <Layer>
          {visibleTokens.map(t => (
            <TokenNode
              key={t.id}
              token={t}
              scene={scene}
              gm={gm}
              canDrag={tool === 'select' && (gm || (t.kind === 'pc' && me.characterId !== null && t.refId === String(me.characterId)))}
              selected={selected.includes(t.id)}
              isTurn={turnTokenId === t.id}
              onClick={(evt) => clickSelect(t.id, evt)}
              // Double-click opens directly; only the right-click path is gated by right-drag pan detection.
              onMenu={(x, y, direct) => { if (!gm) return; const open = () => onTokenMenu(t.id, x, y); if (direct) open(); else requestMenu(open); }}
              onDrag={n => dragTo(t, n)}
              onDragEnd={n => dragEnd(t, n)}
            />
          ))}
        </Layer>

        {/* 5. Fog */}
        <Layer listening={false} opacity={gm ? 0.55 : 1}>
          {layers.fog && (
            <>
              <Rect x={-scene.mapWidth} y={-scene.mapHeight} width={scene.mapWidth * 3} height={scene.mapHeight * 3} fill={FOG_COLOR} />
              {scene.fog.map((op, i) => <FogOpNode key={i} op={op} />)}
            </>
          )}
        </Layer>

        {/* 6. Overlay: previews, calibration, pings */}
        <Layer listening={false}>
          {preview && <PreviewNode pv={preview} scene={scene} color={drawColor} />}
          {poly.length >= 2 && <Line points={poly} stroke="#e7c98a" strokeWidth={2} dash={[6, 4]} closed={false} />}
          {calib.length === 1 && <Circle x={calib[0].x} y={calib[0].y} radius={5} fill="#e7c98a" />}
          {pings.map(p => <PingRing key={p.key} x={p.x} y={p.y} />)}
        </Layer>
      </Stage>

      <Hud scene={scene} view={view} preview={preview} />
    </div>
  );
}

// ---------------------------------------------------------------------------------
function GridShape({ scene }: { scene: Scene }) {
  const color = scene.gridColor;
  const opacity = scene.gridOpacity;
  return (
    <Shape
      stroke={color}
      strokeWidth={1}
      opacity={opacity}
      listening={false}
      perfectDrawEnabled={false}
      sceneFunc={(ctx, shape) => {
        const W = scene.mapWidth, H = scene.mapHeight;
        if (scene.gridType === 'hex') {
          const { R, colW, rowH } = hexGeom(scene);
          const cols = Math.ceil(W / colW) + 2;
          const rows = Math.ceil(H / rowH) + 2;
          for (let c = -2; c < cols; c++) {
            const yShift = ((c % 2) + 2) % 2 === 1 ? rowH / 2 : 0;
            for (let r = -2; r < rows; r++) {
              const cx = scene.offsetX + c * colW;
              const cy = scene.offsetY + yShift + r * rowH;
              if (cx < -R * 2 || cx > W + R * 2 || cy < -R * 2 || cy > H + R * 2) continue;
              const pts = hexPoints(cx, cy, R);
              ctx.beginPath();
              ctx.moveTo(pts[0], pts[1]);
              for (let k = 2; k < pts.length; k += 2) ctx.lineTo(pts[k], pts[k + 1]);
              ctx.closePath();
            }
          }
        } else {
          const g = scene.gridPx;
          const x0 = ((scene.offsetX % g) + g) % g;
          const y0 = ((scene.offsetY % g) + g) % g;
          ctx.beginPath();
          for (let x = x0; x <= W; x += g) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
          for (let y = y0; y <= H; y += g) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
        }
        ctx.fillStrokeShape(shape);
      }}
    />
  );
}

function FogOpNode({ op }: { op: FogOp }) {
  const reveal = op.kind === 'reveal';
  const comp = reveal ? 'destination-out' : 'source-over';
  const s = op.shape;
  if (s.type === 'circle') return <Circle x={s.x} y={s.y} radius={s.r} fill={reveal ? '#000' : FOG_COLOR} globalCompositeOperation={comp} listening={false} />;
  if (s.type === 'poly') return <Line points={s.points} closed fill={reveal ? '#000' : FOG_COLOR} globalCompositeOperation={comp} listening={false} />;
  return (
    <Line points={s.points} stroke={reveal ? '#000' : FOG_COLOR} strokeWidth={s.r * 2} lineCap="round" lineJoin="round"
      tension={0.3} globalCompositeOperation={comp} listening={false} />
  );
}

/** A drawing; when selected, the same outline is traced again in the white dashed stroke that marks a selected token. */
function DrawingNode({ d, selected }: { d: Drawing; selected: boolean }) {
  const shape = drawingShape(d, false);
  if (!shape || !selected) return shape;
  return <>{shape}{drawingShape(d, true)}</>;
}

function drawingShape(d: Drawing, outline: boolean) {
  const col = d.color;
  // The outline pass is not hit-testable and carries no id/name, so erase and select still find the drawing itself.
  const look = outline
    ? { stroke: '#ffffff', strokeWidth: d.kind === 'freehand' ? 1.5 : 2, dash: [4, 3], listening: false }
    : { id: d.id, name: 'drawing', stroke: col, strokeWidth: d.kind === 'freehand' ? 3 : 2 };
  const fill = outline ? undefined : `${col}22`;
  switch (d.kind) {
    case 'freehand':
      return <Line {...look} points={d.points} hitStrokeWidth={16} lineCap="round" lineJoin="round" tension={0.4} opacity={0.9} />;
    case 'circle':
      return <Circle {...look} x={d.points[0]} y={d.points[1]} radius={d.size ?? 0} fill={fill} />;
    case 'cube':
      return <Rect {...look} x={d.points[0]} y={d.points[1]} width={d.size ?? 0} height={d.size ?? 0} fill={fill} />;
    case 'line': {
      const w = d.width ?? 10;
      return <Rect {...look} x={d.points[0]} y={d.points[1]} width={d.size ?? 0} height={w} rotation={((d.angle ?? 0) * 180) / Math.PI} offsetY={w / 2} fill={fill} />;
    }
    case 'cone': {
      const a = d.angle ?? 0, L = d.size ?? 0, h = Math.atan(0.5); // ~26.6° half-angle, 53° cone
      const ox = d.points[0], oy = d.points[1];
      const pts = [ox, oy, ox + L * Math.cos(a - h), oy + L * Math.sin(a - h), ox + L * Math.cos(a + h), oy + L * Math.sin(a + h)];
      return <Line {...look} points={pts} closed fill={fill} />;
    }
    default:
      return null;
  }
}

function PreviewNode({ pv, scene, color }: { pv: Preview; scene: Scene; color: string }) {
  const g = scene.gridPx;
  if (pv.kind === 'draw' || pv.kind === 'fog-stroke') {
    return <Line points={pv.points} stroke={pv.kind === 'draw' ? color : '#ffffff'} strokeWidth={pv.kind === 'draw' ? 3 : 1} opacity={0.6} lineCap="round" lineJoin="round" dash={pv.kind === 'fog-stroke' ? [4, 4] : undefined} />;
  }
  if (pv.kind === 'fog-rect') {
    return <Rect x={Math.min(pv.a.x, pv.b.x)} y={Math.min(pv.a.y, pv.b.y)} width={Math.abs(pv.b.x - pv.a.x)} height={Math.abs(pv.b.y - pv.a.y)} stroke="#e7c98a" dash={[6, 4]} strokeWidth={2} />;
  }
  if (pv.kind === 'fog-circle') {
    return <Circle x={pv.a.x} y={pv.a.y} radius={Math.hypot(pv.b.x - pv.a.x, pv.b.y - pv.a.y)} stroke="#e7c98a" dash={[6, 4]} strokeWidth={2} />;
  }
  if (pv.kind === 'ruler') {
    const { feet } = distanceFeet(scene, pv.a.x, pv.a.y, pv.b.x, pv.b.y);
    const mx = (pv.a.x + pv.b.x) / 2, my = (pv.a.y + pv.b.y) / 2;
    return (
      <Group>
        <Line points={[pv.a.x, pv.a.y, pv.b.x, pv.b.y]} stroke="#e7c98a" strokeWidth={2.5} dash={[10, 6]} />
        <Circle x={pv.a.x} y={pv.a.y} radius={4} fill="#e7c98a" />
        <Circle x={pv.b.x} y={pv.b.y} radius={4} fill="#e7c98a" />
        <Text x={mx + 8} y={my - 18} text={`${feet} ft`} fontSize={Math.max(12, g / 4)} fill="#f3e6c8" fontStyle="bold" shadowColor="#000" shadowBlur={4} />
      </Group>
    );
  }
  if (pv.kind === 'cube') {
    const r = cubeRect(scene, pv.a, pv.b);
    if (!r) return null;
    const ft = Math.round((r.side / feetToPx(scene, 5)) * 5);
    return <Group><Rect x={r.x} y={r.y} width={r.side} height={r.side} stroke={color} fill={`${color}22`} strokeWidth={2} /><Text x={r.x + 10} y={r.y - 18} text={`${ft} ft`} fontSize={Math.max(12, g / 4)} fill="#f3e6c8" fontStyle="bold" /></Group>;
  }
  // templates
  const dx = pv.b.x - pv.a.x, dy = pv.b.y - pv.a.y;
  const raw = Math.hypot(dx, dy);
  const size = Math.max(1, Math.round(raw / g)) * g;
  const angle = Math.atan2(dy, dx);
  const feet = (size / g) * scene.ftPerCell;
  const label = <Text x={pv.a.x + 10} y={pv.a.y - 18} text={`${feet} ft`} fontSize={Math.max(12, g / 4)} fill="#f3e6c8" fontStyle="bold" />;
  if (pv.kind === 'circle') return <Group><Circle x={pv.a.x} y={pv.a.y} radius={size} stroke={color} fill={`${color}22`} strokeWidth={2} />{label}</Group>;
  if (pv.kind === 'line') {
    const w = feetToPx(scene, 5);
    return <Group><Rect x={pv.a.x} y={pv.a.y} offsetY={w / 2} width={size} height={w} rotation={(angle * 180) / Math.PI} stroke={color} fill={`${color}22`} strokeWidth={2} />{label}</Group>;
  }
  const h = Math.atan(0.5);
  const pts = [pv.a.x, pv.a.y, pv.a.x + size * Math.cos(angle - h), pv.a.y + size * Math.sin(angle - h), pv.a.x + size * Math.cos(angle + h), pv.a.y + size * Math.sin(angle + h)];
  return <Group><Line points={pts} closed stroke={color} fill={`${color}22`} strokeWidth={2} />{label}</Group>;
}

function PingRing({ x, y }: { x: number; y: number }) {
  const ref = useRef<Konva.Circle>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const tw = new Konva.Tween({ node, duration: 1.5, scaleX: 3, scaleY: 3, opacity: 0, easing: Konva.Easings.EaseOut });
    tw.play();
    return () => tw.destroy();
  }, []);
  return <Circle ref={ref} x={x} y={y} radius={22} stroke="#e7c98a" strokeWidth={3} />;
}

function TokenNode(props: {
  token: Token; scene: Scene; gm: boolean; canDrag: boolean; selected: boolean; isTurn: boolean;
  onClick: (e: Konva.KonvaEventObject<MouseEvent>) => void;
  onMenu: (x: number, y: number, direct?: boolean) => void;
  onDrag: (n: Konva.Node) => void;
  onDragEnd: (n: Konva.Node) => void;
}) {
  const { token: t, scene, gm, canDrag, selected, isTurn } = props;
  const conditions = useStore(st => st.refs?.conditions);
  const openMenu = (e: Konva.KonvaEventObject<MouseEvent>, direct = false) => {
    if (!gm) return;
    const p = e.target.getStage()?.getPointerPosition();
    if (p) props.onMenu(p.x, p.y, direct);
  };
  const px = t.size * scene.gridPx;
  const ringW = px * TOKEN.ringW;
  const r = px / 2 - ringW / 2;
  const barW = px * (1 - 2 * TOKEN.barInset);
  const barH = px * TOKEN.barH;
  const barY = px - px * TOKEN.barBottom - barH;
  const badgeW = px * TOKEN.badgeW;
  const badgeH = px * TOKEN.badgeH;
  const badgeArcR = px * TOKEN.badgeArcR;
  const [img] = useImage(t.portrait ?? '');
  const ring = t.layer === 'secret' ? '#4e9a94' : RING[t.faction];
  const hpRatio = t.hp !== null && t.maxHp ? Math.max(0, Math.min(1, t.hp / t.maxHp)) : null;
  const dim = t.hidden || t.layer === 'secret' ? 0.45 : 1;
  const barColor = hpRatio === null ? '#5a5245' : hpRatio > 0.5 ? '#5fb486' : hpRatio > 0.25 ? '#d1ad63' : '#d35a52';
  const initials = t.name.trim().slice(0, 2).toUpperCase() || '?';

  // Dimming is per part, not on the whole group: Konva applies a group's opacity to each shape in turn, so the
  // hidden token's dashed ring would show through its condition badges. Badge fills are drawn opaque instead.
  return (
    <Group
      x={t.x} y={t.y}
      draggable={canDrag}
      // Stop the press from bubbling to the draggable Stage, which would otherwise pan the map with the token.
      onMouseDown={(e) => { if (canDrag) e.cancelBubble = true; }}
      onTouchStart={(e) => { if (canDrag) e.cancelBubble = true; }}
      onDragMove={e => props.onDrag(e.target)}
      onDragEnd={e => props.onDragEnd(e.target)}
      onClick={props.onClick}
      onContextMenu={(e) => { e.evt.preventDefault(); openMenu(e); }}
      onDblClick={(e) => openMenu(e, true)}
      onMouseEnter={(e) => { const s = e.target.getStage(); if (s && canDrag) s.container().style.cursor = 'grab'; }}
      onMouseLeave={(e) => { const s = e.target.getStage(); if (s) s.container().style.cursor = ''; }}
    >
      <Group opacity={dim}>
        {isTurn && <Circle x={px / 2} y={px / 2} radius={px / 2 + px * TOKEN.turnGap} stroke="#f0d48a" strokeWidth={px * TOKEN.turnW} shadowColor="#f0d48a" shadowBlur={px * TOKEN.turnBlur} />}
        {selected && <Circle x={px / 2} y={px / 2} radius={px / 2 + px * TOKEN.selGap} stroke="#ffffff" strokeWidth={px * TOKEN.selW} dash={TOKEN.selDash.map(d => d * px)} />}
        <Circle x={px / 2} y={px / 2} radius={px / 2} fill="#0b0a08" />
        {img ? (
          <Group clipFunc={(ctx) => { ctx.beginPath(); ctx.arc(px / 2, px / 2, r, 0, Math.PI * 2, false); ctx.closePath(); }}>
            <KImage image={img} x={0} y={0} width={px} height={px} />
          </Group>
        ) : (
          <>
            <Circle x={px / 2} y={px / 2} radius={r} fill={t.faction === 'enemy' ? '#4a1f1c' : t.faction === 'ally' ? '#1f3a2c' : '#33291b'} />
            <Text x={0} y={px / 2 - px / 6} width={px} align="center" text={initials} fontSize={px / 3} fontStyle="bold" fill="#eadcb9" fontFamily="Cinzel, Georgia, serif" />
          </>
        )}
        <Circle x={px / 2} y={px / 2} radius={r} stroke={ring} strokeWidth={ringW} dash={t.hidden || t.layer === 'secret' ? TOKEN.hiddenDash.map(d => d * px) : undefined} />
        {hpRatio !== null && (
          <>
            <Rect x={px * TOKEN.barInset} y={barY} width={barW} height={barH} cornerRadius={barH / 2} fill="#120f0c" stroke="#000" strokeWidth={px * TOKEN.barStroke} />
            <Rect x={px * TOKEN.barInset} y={barY} width={Math.max(0, barW * hpRatio)} height={barH} cornerRadius={barH / 2} fill={barColor} />
          </>
        )}
      </Group>
      {/* Only known conditions get a badge: an unknown id (a homebrew condition since deleted) has no label. */}
      {t.conditions.flatMap(c => conditions?.find(x => x.id === c) ?? []).slice(0, 4).map(({ id: c, short }, i) => {
        const a = (TOKEN.badgeAngles[i] * Math.PI) / 180;
        return (
          <Group key={c} x={px / 2 + badgeArcR * Math.cos(a)} y={px / 2 - badgeArcR * Math.sin(a)}>
            <Rect x={-badgeW / 2} y={-badgeH / 2} width={badgeW} height={badgeH} cornerRadius={badgeH / 2} fill="#1a1510" />
            <Group opacity={dim}>
              <Rect x={-badgeW / 2} y={-badgeH / 2} width={badgeW} height={badgeH} cornerRadius={badgeH / 2} stroke="#d1ad63" strokeWidth={px * TOKEN.badgeStroke} />
              <Text x={-badgeW / 2} y={-badgeH / 2} width={badgeW} height={badgeH} align="center" verticalAlign="middle" wrap="none" text={short} fontSize={px * TOKEN.badgeFont} fill="#f3e6c8" fontStyle="bold" />
            </Group>
          </Group>
        );
      })}
      {(gm || t.kind !== 'monster') && (
        <Text x={-px * TOKEN.nameOverhang} y={px + px * TOKEN.nameGap} width={px * (1 + 2 * TOKEN.nameOverhang)} align="center" text={t.name} fontSize={px * TOKEN.nameFont} fill="#f3e6c8" shadowColor="#000" shadowBlur={px * TOKEN.nameBlur} listening={false} opacity={dim} />
      )}
    </Group>
  );
}

function Hud({ scene, view, preview }: { scene: Scene; view: { scale: number }; preview: Preview | null }) {
  return (
    <div className="pointer-events-none absolute bottom-2 left-3 text-[11px] text-muted/80 stat-num">
      {scene.gridType === 'hex' ? 'hex grid' : 'square grid'} · {scene.ftPerCell} ft/cell · {Math.round(view.scale * 100)}%{preview ? '' : ''}
    </div>
  );
}

