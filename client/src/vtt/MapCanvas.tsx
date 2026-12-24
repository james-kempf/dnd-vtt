// The battlemap. Five Konva layers, bottom to top: map image, grid, drawings, tokens, fog;
// a sixth overlay holds in-progress previews and pings so they show above the fog.
// Fog is erased with destination-out, so a player's screen really lacks the hidden map.
// Dynamic fog: the server sends a player only their sight polygons (never walls) and only the tokens in sight, the GM
// the sight of all player characters, and everyone the shared explored areas;
// walls are drawn and edited by the GM alone.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Stage, Layer, Image as KImage, Rect, Line, Circle, Group, Text, Shape } from 'react-konva';
import Konva from 'konva';
import useImage from 'use-image';
import type { Drawing, FogOp, Scene, Token, Wall } from '../../../shared/types';
import { nearestOnWall } from '../../../shared/walls';
import { legacyDrawColor } from '../../../shared/drawColors';
import { live } from '../lib/socket';
import { useStore } from '../lib/store';
import { bus } from '../lib/bus';
import { distanceFeet, feetToPx, hexGeom, hexPoints, snapGroup, snapTopLeft } from './geometry';
import TokenMenu from './TokenMenu';

export type Tool =
  | 'select' | 'ruler' | 'ping' | 'draw' | 'cone' | 'circle' | 'cube' | 'line' | 'erase' | 'calibrate'
  | 'fog-brush' | 'fog-rect' | 'fog-circle' | 'fog-poly' | 'wall' | 'door';

/** GM-only tools. */
export const FOG_TOOLS: Tool[] = ['fog-brush', 'fog-rect', 'fog-circle', 'fog-poly', 'wall', 'door'];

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
  /** Tokens acting now: ringed in gold. */
  turnTokenIds: ReadonlySet<string>;
  /** The two clicks: the first is on a grid corner. */
  onCalibrated: (corner: P, px: number) => void;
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
/** Dynamic fog: how soft the edge of a player's sight and explored areas is (canvas blur, screen px). */
const SIGHT_EDGE_BLUR = 3;
/** Dynamic fog: how dark explored areas out of sight stay for players (opacity of the fog over them). */
const EXPLORED_FOG = 0.6;
/** The GM's dynamic fog, see-through and grayscale: the three states differ in darkness. The map out of sight is
 *  darkened; unexplored areas get the fog on top. Darkening alone barely shows on a dark map, so explored
 *  areas are also lifted slightly with white, and what is in sight more. */
const GM_EXPLORED_COLOR = '#000000';
const GM_EXPLORED_FOG = 0.45;
const GM_UNEXPLORED_FOG = 0.5;
const GM_EXPLORED_LIFT = 0.05;
const GM_SIGHT_LIFT = 0.1;
/** The GM's fog on scenes without dynamic fog. */
const GM_FOG = 0.55;
const WALL_COLOR = '#5fa8d8';
const DOOR_COLOR = '#e0913a';
/** Wall and door ends snap to an existing wall end or (square grids) a grid corner, and door ends to anywhere on a wall,
 *  within this many screen pixels. */
const WALL_SNAP = 18;
/** Zoomed out, the snap distance shrinks to WALL_SNAP_CELLS of a grid cell, which leaves room between grid corners, but
 *  never below WALL_SNAP_MIN screen pixels. */
const WALL_SNAP_CELLS = 0.45;
const WALL_SNAP_MIN = 12;
/** A second press this soon (ms) on a door just erased is the same gesture: it must not erase the wall that fills its place. */
const ERASE_REPEAT_MS = 500;
/** Waypoints one token drag may drop: the server takes routes of up to 32 positions, start and end included. */
const ROUTE_MAX_WAYPOINTS = 30;
/** After a group drop, when the server's answer to every move is in (see settleGroup). */
const GROUP_SETTLE_MS = 1000;
const RULER_COLOR = '#e7c98a';

/** Glides announced by token:moved (lib/socket.ts) for a step of a route, by token id; the token's next render takes it. */
const glides = new Map<string, { ms: number; at: number }>();
bus.on('token:glide', (p: { id: string; ms: number }) => glides.set(p.id, { ms: p.ms, at: performance.now() }));
const takeGlide = (id: string): number => {
  const g = glides.get(id);
  glides.delete(id);
  return g && performance.now() - g.at < 500 ? g.ms : 0;
};

/** Set while a token is dragged. A right click then drops a waypoint, and its release must not end the drag: Konva ends
 *  a drag on any mouseup, from a capture listener on window it adds when the first Stage is made. This one is added
 *  first (at import, before any Stage), so it runs first and can keep the release from reaching Konva at all. */
let tokenDragActive = false;
if (typeof window !== 'undefined') {
  window.addEventListener('mouseup', (ev) => {
    if (ev.button === 2 && tokenDragActive && Konva.DD.isDragging) ev.stopImmediatePropagation();
  }, true);
}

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
  // HP bar: a pill as wide as the token (x 0–D) across its bottom edge (y 0.90–1.00D), over the bottom of the ring;
  // its stroke reaches 1.0075D, clear of the name label (1.14D). The fill is clipped to the pill, so it keeps the
  // track's outline at any ratio. The turn and selection rings pass under its ends.
  barInset: 0, barH: 0.1, barBottom: 0, barStroke: 0.015,
  // Condition badges: pills centred on an arc at 0.49D (on the faction ring), drawn over the rings so they can be
  // large enough to read. Slots fill counter-clockwise from the right (32°), so 1–2 badges stay top-right and
  // leave the top-centre clear. Every pill stays above the initials' text box (bottom ≤ -0.177D < -D/6);
  // neighbours clear each other by ≥0.03D vertically (32°/68°) or ≥0.04D horizontally (68°/112°).
  // Width fits the widest 3-letter bold caps ("CON"/"GRA" ≈ 2.22em = 0.26D) without wrapping.
  badgeArcR: 0.49, badgeAngles: [32, 68, 112, 148] /* degrees */, badgeW: 0.31, badgeH: 0.15, badgeFont: 0.115, badgeStroke: 0.015,
  nameFont: 0.15, nameGap: 0.14 /* turnGap + turnW/2 + 0.02: label clears the turn ring */, nameOverhang: 0.5, nameBlur: 0.04,
} as const;

export default function MapCanvas(props: Props) {
  const { scene, gm, me, tool, fogMode, selected, onSelect, turnTokenIds, onCalibrated, onZoomChange, onDropToken } = props;
  const drawColor = props.drawColor ?? legacyDrawColor(gm);
  const wrap = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const [size, setSize] = useState({ w: 0, h: 0 }); // 0 until the container is measured
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const [preview, setPreview] = useState<Preview | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null); // the token whose menu is open (GM)
  const [poly, setPoly] = useState<number[]>([]);
  const [calib, setCalib] = useState<P[]>([]);
  const [pings, setPings] = useState<{ key: string; x: number; y: number }[]>([]);
  // Wall tool: the end of the wall chain being drawn, and the pointer for its preview segment.
  const [wallFrom, setWallFrom] = useState<P | null>(null);
  const [wallTo, setWallTo] = useState<P | null>(null);
  const explored = useExplored(scene.explored);
  // The GM's full fog is made see-through as a finished picture (CSS on the layer's canvas): Konva's layer opacity
  // applies to every shape, so reveals and cutouts would erase only part of it and repeated hides stack darker.
  const fogLayer = useRef<Konva.Layer>(null);
  const fogOpacity = !gm ? 1 : scene.sight ? GM_UNEXPLORED_FOG : GM_FOG;
  useLayoutEffect(() => {
    const el = fogLayer.current?.getNativeCanvasElement();
    if (el) el.style.opacity = String(fogOpacity);
  }, [fogOpacity]);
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

  // "Show on the map": the token moves to the middle of the view, at the same zoom, under a ping only this viewer sees.
  const focusToken = useRef((_id: string) => {});
  focusToken.current = (id) => {
    const t = scene.tokens.find(x => x.id === id);
    if (!t) return;
    const half = (t.size * scene.gridPx) / 2;
    const x = t.x + half, y = t.y + half;
    setView(v => ({ ...v, x: size.w / 2 - x * v.scale, y: size.h / 2 - y * v.scale }));
    const key = `focus-${Date.now()}`;
    setPings(ps => [...ps, { key, x, y }]);
    setTimeout(() => setPings(ps => ps.filter(q => q.key !== key)), 1700);
  };
  useEffect(() => bus.on('token:focus', (id: string) => focusToken.current(id)), []);

  const toMap = (): P | null => {
    const st = stageRef.current;
    return st?.getRelativePointerPosition() ?? null;
  };

  const emitDrawing = (d: Partial<Drawing> & Pick<Drawing, 'kind' | 'points'>) => {
    live.addDrawing(scene.id, { id: '', color: drawColor, gmOnly: false, author: me.name, ...d } as Drawing);
  };

  // ---- walls (GM) ---------------------------------------------------------------------
  const walls = scene.walls ?? [];
  const setWalls = (next: Wall[]) => live.updateScene(scene.id, { walls: next });
  // The server fills a door erased between two walls with a wall of the same id (fillDoor).
  const erasedDoor = useRef({ id: '', at: 0 });
  const eraseWall = (id: string) => {
    const now = performance.now();
    if (erasedDoor.current.id === id && now - erasedDoor.current.at < ERASE_REPEAT_MS) return;
    if (walls.find(w => w.id === id)?.door) erasedDoor.current = { id, at: now };
    setWalls(walls.filter(w => w.id !== id));
  };
  const snapWall = (p: P): P => {
    const tol = Math.max(WALL_SNAP_MIN / view.scale, Math.min(WALL_SNAP / view.scale, scene.gridPx * WALL_SNAP_CELLS));
    let best: P | null = null, bestD = tol;
    for (const w of walls) for (const q of [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }]) {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= bestD) { best = q; bestD = d; }
    }
    if (best) return best;
    let corner: P | null = null;
    if (scene.gridType === 'square') {
      const g = scene.gridPx;
      const q = { x: scene.offsetX + Math.round((p.x - scene.offsetX) / g) * g, y: scene.offsetY + Math.round((p.y - scene.offsetY) / g) * g };
      if (Math.hypot(q.x - p.x, q.y - p.y) <= tol) corner = q;
    }
    if (tool === 'door') {
      // Onto the nearest wall, so the door replaces that part of it; a grid corner on the wall still wins.
      const onWall = (from: P, max: number) => {
        let near: P | null = null;
        for (const w of walls) {
          if (w.door) continue;
          const q = nearestOnWall(from, w), d = Math.hypot(q.x - from.x, q.y - from.y);
          if (d <= max) { near = q; max = d; }
        }
        return near;
      };
      const q = onWall(p, tol);
      if (q && !(corner && onWall(corner, 1))) return { x: Math.round(q.x), y: Math.round(q.y) };
    }
    if (corner) return corner;
    return { x: Math.round(p.x), y: Math.round(p.y) };
  };
  const endWall = () => { setWallFrom(null); setWallTo(null); };
  useEffect(() => { endWall(); setCalib([]); }, [tool, scene.id]);
  useEffect(() => {
    if (!wallFrom) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') endWall(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [wallFrom]);

  // ---- pointer handling ------------------------------------------------------------
  const onDown = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    if ('button' in e.evt && e.evt.button === 2) { endWall(); return; } // right-click is reserved for the token menu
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
        else if (gm && e.target.name() === 'wall') eraseWall(e.target.id());
        break;
      case 'wall': case 'door': {
        if (!gm) break;
        const q = snapWall(p);
        // Each click ends a segment and starts the next one there; double-click, Escape or right-click ends the chain.
        if (wallFrom && (q.x !== wallFrom.x || q.y !== wallFrom.y)) {
          const w: Wall = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, x1: wallFrom.x, y1: wallFrom.y, x2: q.x, y2: q.y };
          setWalls([...walls, tool === 'door' ? { ...w, door: true, open: false } : w]);
        }
        setWallFrom(q);
        break;
      }
      case 'ping': live.addDrawing(scene.id, { id: '', kind: 'ping', points: [p.x, p.y], color: '#e7c98a', gmOnly: false, author: me.name }); break;
      case 'calibrate': {
        e.evt.preventDefault(); // the second press opens a prompt; the press must not take the focus from its field
        const next = [...calib, p];
        if (next.length === 2) {
          const d = Math.hypot(next[1].x - next[0].x, next[1].y - next[0].y);
          setCalib([]);
          onCalibrated(next[0], d);
        } else setCalib(next);
        break;
      }
    }
  };

  const onMove = () => {
    const p = toMap();
    if (p && wallFrom) setWallTo(snapWall(p));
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
    endWall();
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
    if (tokenDrag.current) {
      // A right click during a token drag drops a waypoint: no pan, and no menu from its contextmenu (see requestMenu).
      rightPanMoved.current = true;
      addWaypoint();
      return;
    }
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
  // A drag remembers where its tokens started: the one held first, then, when that one is selected, the rest of the
  // selection the viewer may move. Each right click during it drops a waypoint where the held token is (snapped), and the
  // route (start, waypoints, token) is measured on the overlay. Released with waypoints, the tokens walk the route on the
  // server (token:path); Escape puts them back where they started instead. Without either, a plain drag.
  const tokenDrag = useRef<{ node: Konva.Node; members: { id: string; size: number; x: number; y: number }[]; waypoints: P[]; measuring: boolean } | null>(null);
  const [route, setRoute] = useState<{ size: number; points: P[] } | null>(null);
  const endTokenDrag = () => { tokenDrag.current = null; tokenDragActive = false; setRoute(null); };
  useEffect(() => () => { tokenDragActive = false; }, []);

  // The server applies the same rule to every token.
  const canMoveToken = (t: Token) => gm || (t.kind === 'pc' && me.characterId !== null && t.refId === String(me.characterId));
  const tokenNode = (id: string) => stageRef.current?.find('.token').find(n => n.id() === id);
  /** Where the dragged tokens would land, the held one first. */
  const landing = (d: NonNullable<typeof tokenDrag.current>) =>
    snapGroup(scene, d.members, d.node.x() - d.members[0].x, d.node.y() - d.members[0].y);
  /** Keeps the rest of the group in place around the held token on this screen. */
  const carryGroup = () => {
    const d = tokenDrag.current;
    if (!d) return;
    const [held, ...rest] = d.members;
    for (const m of rest) tokenNode(m.id)?.position({ x: m.x + d.node.x() - held.x, y: m.y + d.node.y() - held.y });
  };
  // A render takes over positions the server sent on the way, which trail the pointer.
  useLayoutEffect(carryGroup);

  const showRoute = (end: P) => {
    const d = tokenDrag.current;
    if (!d) return;
    const points = [d.members[0], ...d.waypoints, end];
    // Only when the snapped end or the waypoints change, not on every pointer move.
    setRoute(r => (r && r.points.length === points.length && r.points[r.points.length - 1].x === end.x && r.points[r.points.length - 1].y === end.y ? r : { size: d.members[0].size, points }));
  };
  const addWaypoint = () => {
    const d = tokenDrag.current;
    if (!d) return;
    const p = landing(d)[0];
    const last = d.waypoints[d.waypoints.length - 1] ?? d.members[0];
    if ((p.x !== last.x || p.y !== last.y) && d.waypoints.length < ROUTE_MAX_WAYPOINTS) d.waypoints.push(p);
    d.measuring = true;
    showRoute(p);
  };

  const dragStart = (t: Token, node: Konva.Node) => {
    const rest = selected.includes(t.id) ? visibleTokens.filter(o => o.id !== t.id && selected.includes(o.id) && canMoveToken(o)) : [];
    tokenDrag.current = { node, members: [t, ...rest].map(({ id, size, x, y }) => ({ id, size, x, y })), waypoints: [], measuring: false };
    tokenDragActive = true;
  };
  const dragTo = () => {
    const d = tokenDrag.current;
    if (!d) return;
    carryGroup();
    if (d.measuring) showRoute(landing(d)[0]);
    const now = performance.now();
    if (now - lastMove.current < 60) return;
    lastMove.current = now;
    const dx = Math.round(d.node.x()) - d.members[0].x, dy = Math.round(d.node.y()) - d.members[0].y;
    for (const m of d.members) live.moveToken(scene.id, m.id, m.x + dx, m.y + dy);
  };
  const dragEnd = () => {
    const d = tokenDrag.current;
    endTokenDrag();
    if (!d) return; // cancelled with Escape: already put back
    const { members, waypoints } = d;
    const [held] = members;
    const to = landing(d);
    const put = (at: P[]) => members.forEach((m, i) => (i ? tokenNode(m.id) : d.node)?.position({ x: at[i].x, y: at[i].y }));
    if (!waypoints.length) {
      put(to);
      members.forEach((m, i) => live.moveToken(scene.id, m.id, to[i].x, to[i].y));
      if (members.length > 1) window.setTimeout(() => settleGroup(members.map(m => m.id)), GROUP_SETTLE_MS);
      return;
    }
    // Back to the start at once; the server's steps then carry them along the route for everyone.
    put(members);
    const stops = waypoints.map(q => snapGroup(scene, members, q.x - held.x, q.y - held.y));
    const path = [members, ...stops, to].filter((q, i, a) => i === 0 || q[0].x !== a[i - 1][0].x || q[0].y !== a[i - 1][0].y);
    members.forEach((m, i) => live.pathToken(scene.id, m.id, path.map(q => ({ x: q[i].x, y: q[i].y }))));
  };
  // A move the server refused gets no answer that would put the token back, so once the answers are in, the group's
  // tokens go where the server has them. For all others that changes nothing.
  const settleGroup = (ids: string[]) => {
    if (tokenDrag.current) return;
    for (const t of useStore.getState().scene?.tokens ?? []) if (ids.includes(t.id)) tokenNode(t.id)?.position({ x: t.x, y: t.y });
  };
  // Escape during a token drag: no route and no move. The drag already sent positions on the way, so the tokens are
  // moved back to their start for everyone, which also gives a player their sight from there again.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const d = tokenDrag.current;
      if (e.key !== 'Escape' || !d) return;
      endTokenDrag();
      d.node.stopDrag(); // fires dragend, which finds no drag and does nothing
      d.members.forEach((m, i) => {
        (i ? tokenNode(m.id) : d.node)?.position({ x: m.x, y: m.y });
        live.moveToken(scene.id, m.id, m.x, m.y);
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [scene.id]);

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

  // Click-to-select, shared by tokens and drawings: shift-click adds or takes off, a plain click selects just this one.
  const clickSelect = (id: string, evt: Konva.KonvaEventObject<MouseEvent>) => {
    if (tool !== 'select') return;
    if (gm && 'button' in evt.evt && evt.evt.button === 2) return;
    if ('shiftKey' in evt.evt && evt.evt.shiftKey) onSelect(selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id]);
    else onSelect([id]);
  };

  // ---- render helpers ---------------------------------------------------------------
  const visibleTokens = useMemo(() => {
    return scene.tokens
      .filter(t => layers.tokens && (gm || !t.hidden))
      // The secret layer is the GM's alone, who always sees it.
      .filter(t => gm || t.layer !== 'secret');
  }, [scene.tokens, layers.tokens, gm]);

  const menuToken = gm && menuId !== null ? scene.tokens.find(t => t.id === menuId) : undefined;
  const drawings = scene.drawings.filter(d => d.kind !== 'ping');
  const stageDraggable = tool === 'select';
  const cursor = tool === 'select' ? 'default' : 'crosshair';

  return (
    <>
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
              canDrag={tool === 'select' && canMoveToken(t)}
              selected={selected.includes(t.id)}
              isTurn={turnTokenIds.has(t.id)}
              onClick={(evt) => clickSelect(t.id, evt)}
              // Double-click opens directly; only the right-click path is gated by right-drag pan detection.
              onMenu={(direct) => { if (!gm || tokenDrag.current) return; const open = () => setMenuId(t.id); if (direct) open(); else requestMenu(open); }}
              onDragStart={n => dragStart(t, n)}
              onDrag={dragTo}
              onDragEnd={dragEnd}
            />
          ))}
        </Layer>

        {/* 5. Fog. Under dynamic fog there are two: a dim one over everything out of sight, and a full one over what
            is neither explored nor revealed by the GM's manual fog. The GM sees through both. */}
        {layers.fog && scene.sight && (
          <Layer listening={false}>
            {/* Opacity on the rect, not the layer: Konva multiplies layer opacity into every shape, so the cutout
                would only erase part of the fog and leave visible areas tinted. */}
            {gm
              ? <Rect width={scene.mapWidth} height={scene.mapHeight} fill={GM_EXPLORED_COLOR} opacity={GM_EXPLORED_FOG} />
              : <Rect x={-scene.mapWidth} y={-scene.mapHeight} width={scene.mapWidth * 3} height={scene.mapHeight * 3} fill={FOG_COLOR} opacity={EXPLORED_FOG} />}
            <SightCutout sight={scene.sight} />
            {gm && explored && <Shape listening={false} opacity={GM_EXPLORED_LIFT}
              sceneFunc={ctx => ctx._context.drawImage(explored, 0, 0, scene.mapWidth, scene.mapHeight)} />}
            {gm && <SightLift sight={scene.sight} />}
          </Layer>
        )}
        <Layer ref={fogLayer} listening={false}>
          {layers.fog && (
            <>
              <Rect x={-scene.mapWidth} y={-scene.mapHeight} width={scene.mapWidth * 3} height={scene.mapHeight * 3} fill={FOG_COLOR} />
              {scene.fog.map((op, i) => <FogOpNode key={i} op={op} />)}
              {scene.sight && explored && <ExploredCutout canvas={explored} width={scene.mapWidth} height={scene.mapHeight} />}
              {scene.sight && <SightCutout sight={scene.sight} />}
            </>
          )}
        </Layer>

        {/* Walls and doors: the GM's only. Erasable with the erase tool; a click with the select tool opens or closes a door. */}
        {gm && (scene.vision || FOG_TOOLS.includes(tool)) && (
          <Layer listening={tool === 'erase' || tool === 'select'}>
            {walls.map(w => (
              <Line key={w.id} id={w.id} name="wall" points={[w.x1, w.y1, w.x2, w.y2]} hitStrokeWidth={14}
                stroke={w.door ? DOOR_COLOR : WALL_COLOR} strokeWidth={w.door ? 5 : 3} lineCap="round"
                dash={w.door && w.open ? [8, 6] : undefined} opacity={0.9}
                listening={tool === 'erase' || (tool === 'select' && !!w.door)}
                onClick={() => { if (tool === 'select' && w.door) setWalls(walls.map(x => (x.id === w.id ? { ...x, open: !x.open } : x))); }}
                onMouseEnter={(e) => { const st = e.target.getStage(); if (st) st.container().style.cursor = 'pointer'; }}
                onMouseLeave={(e) => { const st = e.target.getStage(); if (st) st.container().style.cursor = ''; }} />
            ))}
          </Layer>
        )}

        {/* 6. Overlay: previews, calibration, pings */}
        <Layer listening={false}>
          {preview && <PreviewNode pv={preview} scene={scene} color={drawColor} />}
          {route && <RouteNode route={route} scene={scene} />}
          {poly.length >= 2 && <Line points={poly} stroke="#e7c98a" strokeWidth={2} dash={[6, 4]} closed={false} />}
          {calib.length === 1 && <Circle x={calib[0].x} y={calib[0].y} radius={5} fill="#e7c98a" />}
          {wallFrom && <Circle x={wallFrom.x} y={wallFrom.y} radius={4 / view.scale} fill={tool === 'door' ? DOOR_COLOR : WALL_COLOR} />}
          {wallFrom && wallTo && <Line points={[wallFrom.x, wallFrom.y, wallTo.x, wallTo.y]} stroke={tool === 'door' ? DOOR_COLOR : WALL_COLOR} strokeWidth={3} dash={[6, 4]} />}
          {pings.map(p => <PingRing key={p.key} x={p.x} y={p.y} />)}
        </Layer>
      </Stage>

      <Hud scene={scene} view={view} preview={preview} />
    </div>
    {/* Beside the canvas element, not in it, so the menu does not get its cursor, right-drag pan and drop handling. */}
    {menuToken && (
      <TokenMenu key={menuToken.id} sceneId={scene.id} token={menuToken} view={size} onClose={() => setMenuId(null)}
        at={{ x: view.x + menuToken.x * view.scale, y: view.y + menuToken.y * view.scale, size: menuToken.size * scene.gridPx * view.scale }} />
    )}
    </>
  );
}

// ---------------------------------------------------------------------------------
/** A scene's explored areas (scene.explored, kept by the server) as a canvas of one pixel per cell; null: none. */
function useExplored(explored: Scene['explored']): HTMLCanvasElement | null {
  return useMemo(() => {
    if (!explored) return null;
    const canvas = document.createElement('canvas');
    canvas.width = explored.w;
    canvas.height = explored.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const img = ctx.createImageData(explored.w, explored.h);
    const px = new Uint32Array(img.data.buffer);
    for (let i = 0; i < explored.runs.length; i += 2) px.fill(0xffffffff, explored.runs[i], explored.runs[i] + explored.runs[i + 1]);
    ctx.putImageData(img, 0, 0);
    return canvas;
  }, [explored]);
}

/** Adds every sight polygon to the current path as its own subpath, all wound the same way so that a nonzero fill
 *  is their union (opposite windings would cancel where two polygons overlap). */
function traceSight(ctx: { moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; closePath(): void }, sight: number[][]) {
  for (const pts of sight) {
    const n = pts.length >> 1;
    if (n < 3) continue;
    let area = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) area += pts[j * 2] * pts[i * 2 + 1] - pts[i * 2] * pts[j * 2 + 1];
    const at = (k: number) => (area < 0 ? n - 1 - k : k);
    ctx.moveTo(pts[at(0) * 2], pts[at(0) * 2 + 1]);
    for (let k = 1; k < n; k++) ctx.lineTo(pts[at(k) * 2], pts[at(k) * 2 + 1]);
    ctx.closePath();
  }
}

/** Erases the viewer's sight from the fog. All polygons are filled as one path (nonzero), so pieces that share an edge
 *  (lit areas are split into convex pieces) leave no anti-aliased hairline seam between them. The fill is blurred by
 *  SIGHT_EDGE_BLUR screen px to soften the edge of vision; only the picture is soft, the tokens a player gets are still
 *  decided on the server. Browsers without canvas filters draw a hard edge. */
function SightCutout({ sight }: { sight: number[][] }) {
  return (
    <Shape
      listening={false}
      fill="#000"
      globalCompositeOperation="destination-out"
      sceneFunc={(ctx, shape) => {
        const native = ctx._context;
        native.save();
        native.filter = `blur(${SIGHT_EDGE_BLUR}px)`;
        ctx.beginPath();
        traceSight(ctx, sight);
        ctx.fillShape(shape);
        native.restore();
      }}
    />
  );
}

/** Brightens the sight polygons a little, with the same soft edge as SightCutout (the GM's view only). */
function SightLift({ sight }: { sight: number[][] }) {
  return (
    <Shape
      listening={false}
      fill="#fff"
      opacity={GM_SIGHT_LIFT}
      sceneFunc={(ctx, shape) => {
        const native = ctx._context;
        native.save();
        native.filter = `blur(${SIGHT_EDGE_BLUR}px)`;
        ctx.beginPath();
        traceSight(ctx, sight);
        ctx.fillShape(shape);
        native.restore();
      }}
    />
  );
}

/** Erases the explored areas (the mask from useExplored, scaled up to the map) from the full fog, blurred like the sight
 *  edge. The blur is applied while drawing, in screen px, so it stays the same width at any zoom. */
function ExploredCutout({ canvas, width, height }: { canvas: HTMLCanvasElement; width: number; height: number }) {
  return (
    <Shape
      listening={false}
      globalCompositeOperation="destination-out"
      sceneFunc={ctx => {
        const native = ctx._context;
        native.save();
        native.filter = `blur(${SIGHT_EDGE_BLUR}px)`;
        native.drawImage(canvas, 0, 0, width, height);
        native.restore();
      }}
    />
  );
}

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
          ctx.beginPath();
          ctx.rect(0, 0, W, H);
          ctx.clip(); // hexes on the edge stop at the map, as square lines do
          ctx.beginPath(); // one path for all: only the last path is stroked
          for (let c = -2; c < cols; c++) {
            const yShift = ((c % 2) + 2) % 2 === 1 ? rowH / 2 : 0;
            for (let r = -2; r < rows; r++) {
              const cx = scene.offsetX + c * colW;
              const cy = scene.offsetY + yShift + r * rowH;
              if (cx < -R * 2 || cx > W + R * 2 || cy < -R * 2 || cy > H + R * 2) continue;
              const pts = hexPoints(cx, cy, R);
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

/** The route of a token drag with waypoints: a ruler from token centre to centre through each waypoint, every segment
 *  labelled with its length and the end with the running total (5-10-5 diagonals on squares, hex steps on hexes). */
function RouteNode({ route, scene }: { route: { size: number; points: P[] }; scene: Scene }) {
  const half = (route.size * scene.gridPx) / 2;
  const pts = route.points.map(p => ({ x: p.x + half, y: p.y + half }));
  const font = Math.max(12, scene.gridPx / 4);
  let total = 0;
  const labels = pts.slice(1).map((b, i) => {
    const a = pts[i];
    const { feet } = distanceFeet(scene, a.x, a.y, b.x, b.y);
    total += feet;
    return <Text key={i} x={(a.x + b.x) / 2 + 8} y={(a.y + b.y) / 2 - 18} text={`${feet} ft`} fontSize={font} fill="#f3e6c8" fontStyle="bold" shadowColor="#000" shadowBlur={4} />;
  });
  const end = pts[pts.length - 1];
  return (
    <Group>
      <Line points={pts.flatMap(p => [p.x, p.y])} stroke={RULER_COLOR} strokeWidth={2.5} dash={[10, 6]} lineJoin="round" />
      {pts.map((p, i) => <Circle key={i} x={p.x} y={p.y} radius={4} fill={RULER_COLOR} />)}
      {labels}
      {pts.length > 2 && (
        <Text x={end.x + half + 6} y={end.y - font / 2} text={`${total} ft total`} fontSize={font} fill="#f3e6c8" fontStyle="bold" shadowColor="#000" shadowBlur={4} />
      )}
    </Group>
  );
}

function PingRing({ x, y }: { x: number; y: number }) {
  const ref = useRef<Konva.Circle>(null);
  useEffect(() => {
    const node = ref.current;
    // With reduced motion the ring stands still until it is taken away.
    if (!node || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const tw = new Konva.Tween({ node, duration: 1.5, scaleX: 3, scaleY: 3, opacity: 0, easing: Konva.Easings.EaseOut });
    tw.play();
    return () => tw.destroy();
  }, []);
  return <Circle ref={ref} x={x} y={y} radius={22} stroke="#e7c98a" strokeWidth={3} />;
}

function TokenNode(props: {
  token: Token; scene: Scene; gm: boolean; canDrag: boolean; selected: boolean; isTurn: boolean;
  onClick: (e: Konva.KonvaEventObject<MouseEvent>) => void;
  onMenu: (direct: boolean) => void;
  onDragStart: (n: Konva.Node) => void;
  onDrag: () => void;
  onDragEnd: () => void;
}) {
  const { token: t, scene, gm, canDrag, selected, isTurn } = props;
  const conditions = useStore(st => st.refs?.conditions);
  // A step of a route glides from where the token was; any other move jumps (react-konva has already set x, y).
  const groupRef = useRef<Konva.Group>(null);
  const shown = useRef({ x: t.x, y: t.y });
  const tween = useRef<Konva.Tween | null>(null);
  useLayoutEffect(() => {
    const from = shown.current;
    shown.current = { x: t.x, y: t.y };
    const ms = takeGlide(t.id);
    tween.current?.destroy();
    tween.current = null;
    const g = groupRef.current;
    if (!ms || !g || g.isDragging() || (from.x === t.x && from.y === t.y)) return;
    g.position(from);
    tween.current = new Konva.Tween({ node: g, duration: ms / 1000, x: t.x, y: t.y });
    tween.current.play();
  }, [t.id, t.x, t.y]);
  useEffect(() => () => tween.current?.destroy(), []);
  // Konva calls any two quick clicks a double click. A right click that opened the menu and a left one that closes it
  // are not: only two left clicks open it.
  const buttons = useRef([0, 0]);
  const px = t.size * scene.gridPx;
  const ringW = px * TOKEN.ringW;
  const r = px / 2 - ringW / 2;
  const barW = px * (1 - 2 * TOKEN.barInset);
  const barH = px * TOKEN.barH;
  const barX = px * TOKEN.barInset;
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
      ref={groupRef} name="token" id={t.id}
      x={t.x} y={t.y}
      draggable={canDrag}
      // Stop the press from bubbling to the draggable Stage, which would otherwise pan the map with the token.
      onMouseDown={(e) => { if (canDrag) e.cancelBubble = true; }}
      onTouchStart={(e) => { if (canDrag) e.cancelBubble = true; }}
      onDragStart={e => { tween.current?.destroy(); tween.current = null; props.onDragStart(e.target); }}
      onDragMove={() => props.onDrag()}
      onDragEnd={() => props.onDragEnd()}
      onClick={(e) => { buttons.current = [buttons.current[1], e.evt.button]; props.onClick(e); }}
      onContextMenu={(e) => { e.evt.preventDefault(); props.onMenu(false); }}
      onDblClick={() => { if (buttons.current.every(b => b === 0)) props.onMenu(true); }}
      onMouseEnter={(e) => { const s = e.target.getStage(); if (s && canDrag) s.container().style.cursor = 'grab'; }}
      onMouseLeave={(e) => { const s = e.target.getStage(); if (s) s.container().style.cursor = ''; }}
    >
      <Group opacity={dim}>
        {isTurn && <Circle x={px / 2} y={px / 2} radius={px / 2 + px * TOKEN.turnGap} stroke="#f0d48a" strokeWidth={px * TOKEN.turnW} shadowColor="#f0d48a" shadowBlur={px * TOKEN.turnBlur} />}
        {selected && <Circle x={px / 2} y={px / 2} radius={px / 2 + px * TOKEN.selGap} stroke="#ffffff" strokeWidth={px * TOKEN.selW} dash={TOKEN.selDash.map(d => d * px)} />}
        <Circle x={px / 2} y={px / 2} radius={px / 2} fill="#0b0a08" />
        {!img && (
          <>
            <Circle x={px / 2} y={px / 2} radius={r} fill={t.faction === 'enemy' ? '#4a1f1c' : t.faction === 'ally' ? '#1f3a2c' : '#33291b'} />
            <Text x={0} y={px / 2 - px / 6} width={px} align="center" text={initials} fontSize={px / 3} fontStyle="bold" fill="#eadcb9" fontFamily="Cinzel, Georgia, serif" />
          </>
        )}
        <Circle x={px / 2} y={px / 2} radius={r} stroke={ring} strokeWidth={ringW} dash={t.hidden || t.layer === 'secret' ? TOKEN.hiddenDash.map(d => d * px) : undefined} />
        {/* Token art goes over the faction ring, unclipped, so parts that reach past the circle (a weapon, wings,
            a frame baked into the art) stay visible. */}
        {img && <KImage image={img} x={0} y={0} width={px} height={px} />}
        {hpRatio !== null && (
          <>
            <Rect x={barX} y={barY} width={barW} height={barH} cornerRadius={barH / 2} fill="#120f0c" />
            {/* A square-ended fill clipped to the track's pill: a rounded fill narrower than it is tall would
                collapse into a blob that leaves the track. */}
            {hpRatio > 0 && (
              <Group clipFunc={ctx => ctx.roundRect(barX, barY, barW, barH, barH / 2)}>
                <Rect x={barX} y={barY} width={barW * hpRatio} height={barH} fill={barColor} />
              </Group>
            )}
            <Rect x={barX} y={barY} width={barW} height={barH} cornerRadius={barH / 2} stroke="#000" strokeWidth={px * TOKEN.barStroke} listening={false} />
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

