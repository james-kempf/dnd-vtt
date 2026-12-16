// Headless dice physics (cannon-es). A throw is simulated to rest up front and recorded frame by frame, so the
// renderer knows which face each die lands on before the first frame is drawn and can play the tumble back.
// Seeded: the same seed, dice and tray give the same throw.
import { Body, ContactMaterial, ConvexPolyhedron, GSSolver, Material, Plane, Quaternion, SAPBroadphase, Vec3, World } from 'cannon-es';
import { dieShape, topFace, type ModelKind } from './model';

export interface Bounds { width: number; depth: number }

export interface Recording {
  /** Seconds per recorded frame. */
  step: number;
  frames: number;
  bodies: number;
  /** frames × bodies × [px, py, pz, qx, qy, qz, qw]. */
  poses: Float32Array;
  /** Face index (into dieShape(model).dirs) each die reads at rest. */
  landed: number[];
  /** Die impacts worth a sound: time in seconds and impact speed. */
  impacts: { t: number; speed: number }[];
}

/*
 * Feel, after tumble-dice: strong gravity, damping and low restitution make the dice read as heavy; a grippy floor
 * makes them tip over rather than skate; frictionless die-die and wall contacts let a leaning die slide off flat.
 */
const GRAVITY = 60;
const STEP = 1 / 60;
const MAX_TIME = 8;
const LINEAR_DAMPING = 0.4;
const ANGULAR_DAMPING = 0.5;
const THROW_SPEED: [number, number] = [10, 18];
const THROW_SPIN = 18;
/** Tray span THROW_SPEED suits; smaller trays throw slower so the dice do not pile against the far wall. */
const THROW_REF_SPAN = 14;
/** Slower impacts than this (units/s) make no sound. */
const MIN_IMPACT = 1.5;

/** Settling: still for HOLD seconds (slow, or within a small drift of the pose at the start of the window). */
const HOLD = 0.35;
const STILL_LINEAR = 0.05;
const STILL_ANGULAR = 0.1;
const DRIFT = 0.02;
const DRIFT_ROT = 0.03;
/**
 * Rattle: a die wedged against a wall or a neighbour can rock in a small cycle forever. Each die also passes when
 * its reading face is unchanged and it stays within RATTLE_DRIFT / RATTLE_ROT of its own anchor pose.
 */
const RATTLE_DRIFT = 0.15;
const RATTLE_ROT = 0.1;
/** A die whose reading face is tilted more than this (cosine) is cocked and gets nudged. */
const FLAT = 0.95;
const MAX_NUDGES = 3;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeWorld(bounds: Bounds) {
  const world = new World({ gravity: new Vec3(0, -GRAVITY, 0) });
  world.allowSleep = false;
  world.broadphase = new SAPBroadphase(world);
  const solver = new GSSolver();
  // the default 10 iterations leave pentagon faces (d10, d12) jittering at rest
  solver.iterations = 40;
  world.solver = solver;
  const die = new Material('die'), floor = new Material('floor'), wall = new Material('wall');
  world.addContactMaterial(new ContactMaterial(die, floor, { friction: 0.6, restitution: 0.1 }));
  world.addContactMaterial(new ContactMaterial(die, wall, { friction: 0, restitution: 0.25 }));
  world.addContactMaterial(new ContactMaterial(die, die, { friction: 0, restitution: 0.15 }));
  const ground = new Body({ mass: 0, shape: new Plane(), material: floor });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(ground);
  const hw = bounds.width / 2, hd = bounds.depth / 2;
  for (const [x, z, yaw] of [[-hw, 0, Math.PI / 2], [hw, 0, -Math.PI / 2], [0, -hd, 0], [0, hd, Math.PI]] as const) {
    const w = new Body({ mass: 0, shape: new Plane(), material: wall });
    w.position.set(x, 0, z);
    w.quaternion.setFromEuler(0, yaw, 0);
    world.addBody(w);
  }
  return { world, die };
}

function uniformQuaternion(r: () => number): Quaternion {
  const u1 = r(), u2 = r() * 2 * Math.PI, u3 = r() * 2 * Math.PI;
  const a = Math.sqrt(1 - u1), b = Math.sqrt(u1);
  return new Quaternion(a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3));
}

/** Dice in a row just inside a random tray edge, launched toward the centre with random speed, spread and spin. */
function launch(bodies: Body[], bounds: Bounds, r: () => number): void {
  const range = (lo: number, hi: number): number => lo + (hi - lo) * r();
  const edge = Math.floor(r() * 4);
  const alongX = edge >= 2;
  const edgeLen = alongX ? bounds.width : bounds.depth;
  const inset = 2, spacing = 2.4;
  const perRow = Math.max(1, Math.floor((edgeLen - 2 * inset) / spacing));
  const rowCount = Math.min(perRow, bodies.length);
  const centre = range(-0.2, 0.2) * Math.max(0, edgeLen - 2 * inset - rowCount * spacing);
  const fit = Math.min(1, Math.min(bounds.width, bounds.depth) / THROW_REF_SPAN);
  bodies.forEach((body, i) => {
    const along = centre + ((i % perRow) - (rowCount - 1) / 2) * spacing;
    const across = (edge % 2 === 0 ? -1 : 1) * ((alongX ? bounds.depth : bounds.width) / 2 - inset);
    body.position.set(alongX ? along : across, range(2, 3.5) + Math.floor(i / perRow) * spacing, alongX ? across : along);
    body.quaternion.copy(uniformQuaternion(r));
    const heading = Math.atan2(-body.position.z, -body.position.x) + range(-0.45, 0.45);
    const speed = range(...THROW_SPEED) * fit;
    body.velocity.set(Math.cos(heading) * speed, range(-2, 4), Math.sin(heading) * speed);
    body.angularVelocity.set(range(-THROW_SPIN, THROW_SPIN), range(-THROW_SPIN, THROW_SPIN), range(-THROW_SPIN, THROW_SPIN));
  });
}

type Pose = { p: [number, number, number]; q: Quaternion };
const poseOf = (b: Body): Pose => ({ p: [b.position.x, b.position.y, b.position.z], q: b.quaternion.clone() });
const near = (b: Body, s: Pose, drift = DRIFT, rot = DRIFT_ROT): boolean => {
  if (Math.hypot(b.position.x - s.p[0], b.position.y - s.p[1], b.position.z - s.p[2]) > drift) return false;
  const q = b.quaternion;
  const d = Math.min(1, Math.abs(q.x * s.q.x + q.y * s.q.y + q.z * s.q.z + q.w * s.q.w));
  return 2 * Math.acos(d) <= rot;
};
const still = (b: Body): boolean => b.velocity.length() < STILL_LINEAR && b.angularVelocity.length() < STILL_ANGULAR;

export function simulateThrow(models: readonly ModelKind[], bounds: Bounds, seed: number): Recording {
  const r = rng(seed);
  const { world, die } = makeWorld(bounds);
  const shapes = models.map(dieShape);
  const bodies = shapes.map(s => {
    const body = new Body({
      mass: 1,
      material: die,
      linearDamping: LINEAR_DAMPING,
      angularDamping: ANGULAR_DAMPING,
      shape: new ConvexPolyhedron({ vertices: s.vertices.map(v => new Vec3(...v)), faces: s.faces.map(f => [...f]) }),
    });
    world.addBody(body);
    return body;
  });
  launch(bodies, bounds, r);

  const impacts: Recording['impacts'] = [];
  let time = 0;
  for (const b of bodies) {
    b.addEventListener('collide', (e: { contact?: { getImpactVelocityAlongNormal(): number } }) => {
      const speed = Math.abs(e.contact?.getImpactVelocityAlongNormal() ?? 0);
      if (speed > MIN_IMPACT) impacts.push({ t: time, speed });
    });
  }

  const frames: number[] = [];
  const record = (): void => {
    for (const b of bodies) frames.push(b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
  };
  record();

  let window = bodies.map(poseOf), stillFor = 0, nudges = 0;
  let anchors = bodies.map(poseOf), anchorFaces = bodies.map((b, i) => topFace(shapes[i], b.quaternion).index);
  let rattleFor = bodies.map(() => 0);
  const restart = (): void => {
    stillFor = 0;
    window = bodies.map(poseOf);
    anchors = bodies.map(poseOf);
    anchorFaces = bodies.map((b, i) => topFace(shapes[i], b.quaternion).index);
    rattleFor = bodies.map(() => 0);
  };
  while (time < MAX_TIME) {
    world.step(STEP);
    time += STEP;
    record();
    if (bodies.every((b, i) => still(b) || near(b, window[i]))) stillFor += STEP;
    else { stillFor = 0; window = bodies.map(poseOf); }
    bodies.forEach((b, i) => {
      const face = topFace(shapes[i], b.quaternion).index;
      if (face === anchorFaces[i] && (still(b) || near(b, anchors[i], RATTLE_DRIFT, RATTLE_ROT))) rattleFor[i] += STEP;
      else { rattleFor[i] = 0; anchors[i] = poseOf(b); anchorFaces[i] = face; }
    });
    if (stillFor < HOLD && rattleFor.some(t => t < HOLD)) continue;
    const cocked = bodies.flatMap((b, i) => (topFace(shapes[i], b.quaternion).alignment < FLAT ? [b] : []));
    if (cocked.length === 0 || nudges >= MAX_NUDGES) break;
    // hop each cocked die toward the tray centre with a little spin, then wait for a fresh still window
    nudges++;
    for (const b of cocked) {
      const heading = Math.atan2(-b.position.z, -b.position.x) + (r() - 0.5) * 0.5;
      b.velocity.set(Math.cos(heading) * 2.5, 3 + nudges + r() * 2, Math.sin(heading) * 2.5);
      b.angularVelocity.set((r() - 0.5) * 12, (r() - 0.5) * 12, (r() - 0.5) * 12);
    }
    restart();
  }

  return {
    step: STEP,
    frames: frames.length / (7 * bodies.length),
    bodies: bodies.length,
    poses: Float32Array.from(frames),
    landed: bodies.map((b, i) => topFace(shapes[i], b.quaternion).index),
    impacts,
  };
}
