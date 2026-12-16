// Pure geometry and bookkeeping for the 3D dice (no DOM, WebGL or physics): face tables for the basic dice
// set in client/public/dice/basic, the collision hull of each die, the symmetry rotation that makes a die
// show a chosen face, and the mapping from a server roll to the physical dice to throw.
import { Matrix4, Quaternion, Vector3 } from 'three';

export type ModelKind = 'd4' | 'd6' | 'd8' | 'd10' | 'd12' | 'd20';
/** Number textures: one per model, plus the percentile tens die (the d10 model with "00".."90"). */
export type TextureKind = ModelKind | 'd100';

/**
 * Face normals of each glTF model (model space) and the value printed on that face, read from the face's region
 * of its number texture. A d4 is read at its top vertex: the value is the number missing from the face it rests on.
 * The d10 faces carry 0-9; the d100 texture shows the same faces times ten.
 */
const FACES: Record<ModelKind, readonly (readonly [number, number, number, number])[]> = {
  d4: [[0.5990, -0.5607, 0.5717, 3], [-0.5798, 0.5693, 0.5829, 1], [0.5553, 0.5851, -0.5910, 2], [-0.5745, -0.5937, -0.5635, 4]],
  d6: [[1.0000, -0.0069, -0.0039, 5], [-1.0000, 0.0069, 0.0039, 2], [-0.0038, 0.0079, -1.0000, 4], [0.0038, -0.0079, 1.0000, 3], [-0.0070, -0.9999, -0.0078, 1], [0.0070, 0.9999, 0.0078, 6]],
  d8: [[-0.5883, 0.5688, -0.5747, 3], [-0.5717, -0.5858, -0.5745, 5], [0.5717, 0.5858, 0.5745, 4], [0.5662, 0.5855, -0.5802, 1], [0.5829, -0.5691, -0.5800, 7], [-0.5829, 0.5691, 0.5800, 6], [-0.5662, -0.5855, 0.5802, 8], [0.5883, -0.5688, 0.5747, 2]],
  d10: [[-0.7290, 0.0308, -0.6838, 1], [-0.2024, 0.7243, -0.6591, 7], [0.6201, 0.4376, -0.6512, 3], [0.6018, -0.4331, -0.6710, 5], [-0.2320, -0.6845, -0.6911, 9], [0.7289, -0.0308, 0.6839, 8], [0.2319, 0.6844, 0.6912, 0], [-0.6018, 0.4331, 0.6711, 4], [0.2024, -0.7242, 0.6592, 2], [-0.6200, -0.4375, 0.6513, 6]],
  d12: [[0.0058, -0.8535, -0.5210, 11], [-0.5160, -0.0024, 0.8566, 9], [0.0177, -0.8476, 0.5304, 10], [0.8433, 0.5374, -0.0126, 1], [-0.8578, 0.5140, 0.0068, 8], [0.8578, -0.5140, -0.0068, 4], [-0.0177, 0.8476, -0.5304, 2], [0.5353, 0.0120, 0.8446, 5], [-0.0058, 0.8535, 0.5210, 6], [-0.8433, -0.5374, 0.0126, 7], [0.5160, 0.0024, -0.8566, 3], [-0.5353, -0.0120, -0.8446, 12]],
  d20: [[0.5814, -0.5776, 0.5730, 8], [-0.9358, 0.3525, 0.0040, 5], [0.3546, 0.0065, -0.9350, 19], [-0.5760, -0.5771, -0.5790, 7], [0.5733, 0.5830, -0.5757, 9], [0.0052, -0.9360, 0.3520, 10], [-0.5733, -0.5830, 0.5757, 12], [-0.3546, -0.0065, 0.9350, 2], [-0.9325, -0.3612, 0.0004, 15], [0.9325, 0.3612, -0.0004, 6], [0.0035, -0.9323, -0.3616, 17], [-0.5814, 0.5776, -0.5730, 13], [0.9358, -0.3525, -0.0040, 16], [0.5787, -0.5717, -0.5817, 3], [0.3590, -0.0031, 0.9333, 20], [-0.0052, 0.9360, -0.3520, 11], [-0.0035, 0.9323, 0.3616, 4], [-0.5787, 0.5717, 0.5817, 18], [-0.3590, 0.0031, -0.9333, 1], [0.5760, 0.5771, 0.5790, 14]],
};

/** Distance of each face plane (same order as FACES) from the glTF origin: the mesh's extent along the normal. */
const PLANE_D: Record<ModelKind, readonly number[]> = {
  d4: [0.4927, 0.4665, 0.4146, 0.4265],
  d6: [0.7, 0.7, 0.7, 0.7, 0.7, 0.7],
  d8: [0.664, 0.664, 0.664, 0.664, 0.664, 0.664, 0.664, 0.664],
  d10: [0.7388, 0.7393, 0.7391, 0.7384, 0.7382, 0.7384, 0.7389, 0.7387, 0.7378, 0.738],
  d12: [0.7236, 0.7232, 0.7238, 0.7226, 0.7227, 0.7234, 0.7223, 0.7232, 0.7225, 0.7235, 0.7229, 0.7229],
  d20: Array(20).fill(0.8741),
};

export type Vec3 = [number, number, number];

export interface DieShape {
  kind: ModelKind;
  /** Collision hull, centred on its vertex centroid. */
  vertices: Vec3[];
  /** Hull faces as vertex indices, counter-clockwise seen from outside. */
  faces: number[][];
  /** Unit "reads up" direction per face (the face normal; the opposite vertex for a d4), centred model space. */
  dirs: Vector3[];
  /** Value read when dirs[i] points up. */
  values: number[];
  /** Offset to subtract from the glTF geometry so it lines up with the hull. */
  center: Vec3;
}

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Solves the 3x3 system rows·x = d by Cramer's rule; null when the planes do not meet in one point. */
function intersect(a: Vec3, b: Vec3, c: Vec3, d: Vec3): Vec3 | null {
  const det = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  if (Math.abs(det) < 1e-6) return null;
  const col = (i: number): Vec3[] => [a, b, c].map((r, k) => { const m = [...r] as Vec3; m[i] = d[k]; return m; });
  const det3 = ([p, q, r]: Vec3[]): number =>
    p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0]);
  return [det3(col(0)) / det, det3(col(1)) / det, det3(col(2)) / det];
}

/**
 * Convex polyhedron bounded by the face planes. The measured planes do not meet exactly where three or more should,
 * so corner points closer than MERGE are averaged into one vertex.
 */
function hullFromPlanes(normals: Vec3[], ds: readonly number[]): { vertices: Vec3[]; faces: number[][] } {
  const EPS = 1e-3, MERGE = 0.04, ON_PLANE = 0.04;
  const pts: Vec3[] = [];
  for (let i = 0; i < normals.length; i++) for (let j = i + 1; j < normals.length; j++) for (let k = j + 1; k < normals.length; k++) {
    const p = intersect(normals[i], normals[j], normals[k], [ds[i], ds[j], ds[k]]);
    if (p && normals.every((n, l) => dot(n, p) <= ds[l] + EPS)) pts.push(p);
  }
  const clusters: Vec3[][] = [];
  for (const p of pts) {
    const c = clusters.find(cl => Math.hypot(cl[0][0] - p[0], cl[0][1] - p[1], cl[0][2] - p[2]) < MERGE);
    if (c) c.push(p); else clusters.push([p]);
  }
  const vertices = clusters.map(cl => [0, 1, 2].map(i => cl.reduce((s, p) => s + p[i], 0) / cl.length) as Vec3);
  const faces = normals.map((n, f) => {
    const idx = vertices.flatMap((v, i) => (Math.abs(dot(n, v) - ds[f]) < ON_PLANE ? [i] : []));
    const c = [0, 1, 2].map(i => idx.reduce((s, k) => s + vertices[k][i], 0) / idx.length) as Vec3;
    const nv = new Vector3(...n);
    const u = new Vector3(...vertices[idx[0]]).sub(new Vector3(...c)).normalize();
    const w = new Vector3().crossVectors(nv, u);
    const angle = (k: number): number => {
      const d = new Vector3(...vertices[k]).sub(new Vector3(...c));
      return Math.atan2(d.dot(w), d.dot(u));
    };
    return idx.sort((p, q) => angle(p) - angle(q));
  });
  return { vertices, faces };
}

const shapes = new Map<ModelKind, DieShape>();

export function dieShape(kind: ModelKind): DieShape {
  const cached = shapes.get(kind);
  if (cached) return cached;
  const normals = FACES[kind].map(([x, y, z]) => new Vector3(x, y, z).normalize().toArray() as Vec3);
  const raw = hullFromPlanes(normals, PLANE_D[kind]);
  const center = [0, 1, 2].map(i => raw.vertices.reduce((s, v) => s + v[i], 0) / raw.vertices.length) as Vec3;
  const shape: DieShape = {
    kind,
    vertices: raw.vertices.map(v => [v[0] - center[0], v[1] - center[1], v[2] - center[2]]),
    faces: raw.faces,
    dirs: normals.map(n => (kind === 'd4' ? new Vector3(...n).negate() : new Vector3(...n))),
    values: FACES[kind].map(f => f[3]),
    center,
  };
  shapes.set(kind, shape);
  return shape;
}

const UP = new Vector3(0, 1, 0);

/** Index of the face that reads up for a body orientation, and how squarely it faces up (cosine). */
export function topFace(shape: DieShape, q: { x: number; y: number; z: number; w: number }): { index: number; alignment: number } {
  const quat = new Quaternion(q.x, q.y, q.z, q.w);
  const v = new Vector3();
  let index = 0, alignment = -Infinity;
  shape.dirs.forEach((d, i) => {
    const a = v.copy(d).applyQuaternion(quat).dot(UP);
    if (a > alignment) { alignment = a; index = i; }
  });
  return { index, alignment };
}

/** Rotation taking the frame (a, toward b) to the standard axes' frame, as columns [a, b', a×b']. */
function frame(a: Vector3, b: Vector3): Matrix4 {
  const x = a.clone().normalize();
  const y = b.clone().sub(x.clone().multiplyScalar(b.dot(x))).normalize();
  const z = new Vector3().crossVectors(x, y);
  return new Matrix4().makeBasis(x, y, z);
}

/**
 * A rotation of the die onto itself that carries face `from` to where face `to` is (R·dirs[from] = dirs[to]).
 * Rendering a die at bodyRotation·R makes it show `from` exactly where the physics left `to`, with the mesh still
 * covering the collision hull. Every die here has a rotation group that is transitive on its faces.
 */
export function symmetryRotation(shape: DieShape, from: number, to: number): Quaternion {
  if (from === to) return new Quaternion();
  const dirs = shape.dirs;
  const a = dirs[from], b = dirs[to];
  // a reference direction that is not parallel to `a`, and every candidate image of it around `b`
  const ref = dirs.find(d => Math.abs(d.dot(a)) < 0.95)!;
  const cos = ref.dot(a);
  const inverse = frame(a, ref).invert();
  for (const c of dirs) {
    if (Math.abs(c.dot(b) - cos) > 0.03) continue;
    const m = frame(b, c).multiply(inverse);
    const maps = dirs.every(d => {
      const r = d.clone().applyMatrix4(m);
      return dirs.some(e => e.dot(r) > 0.98);
    });
    if (maps) return new Quaternion().setFromRotationMatrix(m);
  }
  // unreachable for the shipped models; fall back to the shortest arc so the right number still faces up
  return new Quaternion().setFromUnitVectors(a, b);
}

/** Model and number texture for a die with this many sides; null when there is no 3D die for it. */
export function modelFor(sides: number): ModelKind | null {
  return sides === 4 || sides === 6 || sides === 8 || sides === 10 || sides === 12 || sides === 20 ? (`d${sides}` as ModelKind) : null;
}

export interface PlannedBody {
  model: ModelKind;
  texture: TextureKind;
  /** Index into dieShape(model).faces of the face that must end up reading. */
  face: number;
  /** False for dice dropped by kh/kl or advantage/disadvantage. */
  kept: boolean;
}

export interface RolledGroup { sides: number; rolls: number[]; kept: number[] }

function faceOf(model: ModelKind, value: number): number {
  const i = dieShape(model).values.indexOf(value);
  if (i < 0) throw new RangeError(`No ${model} face shows ${value}`);
  return i;
}

/**
 * Physical dice for a server roll, in roll order, capped at `max` bodies. A d100 is two bodies (tens, ones):
 * 100 shows "00" and "0". A d10 shows 10 as "0". Dice without a model (d3, d7, ...) are not thrown.
 */
export function planBodies(groups: readonly RolledGroup[], max: number): PlannedBody[] {
  const out: PlannedBody[] = [];
  for (const g of groups) {
    const left = new Map<number, number>();
    for (const v of g.kept) left.set(v, (left.get(v) ?? 0) + 1);
    for (const v of g.rolls) {
      const n = left.get(v) ?? 0;
      const kept = n > 0;
      if (kept) left.set(v, n - 1);
      if (g.sides === 100) {
        if (out.length + 2 > max) return out;
        out.push({ model: 'd10', texture: 'd100', face: faceOf('d10', Math.floor((v % 100) / 10)), kept });
        out.push({ model: 'd10', texture: 'd10', face: faceOf('d10', v % 10), kept });
        continue;
      }
      const model = modelFor(g.sides);
      if (!model) continue;
      if (out.length + 1 > max) return out;
      out.push({ model, texture: model, face: faceOf(model, model === 'd10' ? v % 10 : v), kept });
    }
  }
  return out;
}
