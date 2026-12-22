// three.js stage for the 3D dice: a transparent full-window canvas that never takes clicks, the basic dice set
// (client/public/dice/basic/default.json: glTF models, number textures, scratched normal map, dissolve noise,
// collision sounds) lit by the shared environment map and recoloured by the viewer's theme (themes.ts). A throw is simulated to rest first (sim.ts); each die's
// mesh is then turned by a symmetry of the die so the face the server rolled ends up where the physics landed.
import {
  ACESFilmicToneMapping, CanvasTexture, Color, DirectionalLight, EquirectangularReflectionMapping,
  Mesh, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator,
  Quaternion, RepeatWrapping, SRGBColorSpace, Scene, ShadowMaterial, TextureLoader,
  Vector2, WebGLRenderer, type BufferGeometry, type Texture, type Vector3,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadDiceSounds, playDiceCollision } from '../lib/audio';
import { dieShape, symmetryRotation, type ModelKind, type PlannedBody, type TextureKind } from './model';
import { simulateThrow, type Bounds, type Recording } from './sim';
import { DICE_THEMES, type DiceThemeId } from './themes';

const ROOT = `${import.meta.env.BASE_URL}dice/`;
const SET = `${ROOT}basic/`;

interface MaterialProps {
  albedoColor: string;
  numberColor: string;
  numberHighlightColor: string;
  metallic: number;
  roughness: number;
  numberTexture: string;
  bumpTexture: string;
  dissolveTexture: string;
}
interface NumberMaps { map: Texture; glow: Texture }
interface DieConfig { modelFile: string; materials: { default: { properties: MaterialProps } } }
interface DiceSet {
  resources: { models: Record<string, string>; textures: Record<string, string>; sounds: Record<string, string> };
}

/** Most physical dice thrown at once; the rest of a big roll is still counted, just not shown. */
export const MAX_BODIES = 20;
const FOV = 35;
/** Seconds the settled dice stay up (numbers lit) before they dissolve. */
const HOLD = 2;
const GLOW_IN = 0.3;
const DISSOLVE = 0.7;
const REDUCED_FADE = 0.25;
/** Impact speed that plays a collision at full volume, and the shortest gap between two collision sounds. */
const LOUD_IMPACT = 12;
const SOUND_GAP = 0.025;
/** Emissive strength of the highlighted numbers on a kept die. */
const GLOW = 1.1;
/**
 * Only the result lights up. A number glows where the die's own surface normal is within this cosine of the result
 * face's normal (number texels sit on the flat faces: >= 0.997 on their own face, <= 0.76 toward any other), or on a
 * d4 where the surface point's direction is within it of the top vertex (>= 0.65 for its numbers, <= 0.35 for others).
 */
const GLOW_FACE_COS = 0.9;
const GLOW_CORNER_COS = 0.5;
/**
 * Halo around a kept result's number, in the highlight colour: the number mask blurred by FACE_HALO_BLUR texels
 * (number textures are 1024 square) adds FACE_HALO times its value to the number's emissive, so light spills from
 * the strokes onto the face around them.
 */
const FACE_HALO = 1.5;
const FACE_HALO_BLUR = 10;
/**
 * Dissolve: the alpha map is the theme's noise (green channel, 0.05..0.93) and the alpha test rises through it.
 * Below the noise floor nothing is cut, so the dice and their shadows stay solid until the dissolve starts, and the
 * shader never has to recompile mid-roll.
 */
const CUT_REST = 0.04;
const CUT_GONE = 0.94;

export interface DiceThrow {
  bodies: PlannedBody[];
  seed: number;
  reducedMotion: boolean;
  theme: DiceThemeId;
  onSettle: () => void;
  onDone: () => void;
}

interface Active {
  rec: Recording;
  meshes: Mesh<BufferGeometry, MeshStandardMaterial>[];
  /** Per die: mesh rotation relative to its physics body (a symmetry of the die). */
  turns: Quaternion[];
  kept: boolean[];
  reduced: boolean;
  phase: 'roll' | 'hold' | 'out';
  t: number;
  phaseAt: number;
  last: number | null;
  nextImpact: number;
  lastSound: number;
  onSettle: () => void;
  onDone: () => void;
}

/**
 * Restricts the material's emissive glow to the result: face `dir` (model space), or for a d4 the corner `dir` points
 * at. The emissive map carries the number mask in red and its blur (the face halo) in green.
 */
function glowOnlyToward(material: MeshStandardMaterial, dir: Vector3, corner: boolean): void {
  if (corner) material.defines = { GLOW_CORNER: '' };
  const uniforms = {
    glowDir: { value: dir.clone() }, glowCos: { value: corner ? GLOW_CORNER_COS : GLOW_FACE_COS }, glowHalo: { value: FACE_HALO },
  };
  // same source for every die, so all dice share one program per variant; the uniforms are per material
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGlowAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef GLOW_CORNER\nvGlowAt = position;\n#else\nvGlowAt = normal;\n#endif');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 glowDir;\nuniform float glowCos;\nuniform float glowHalo;\nvarying vec3 vGlowAt;')
      .replace('#include <emissivemap_fragment>', [
        'vec4 glowMask = texture2D(emissiveMap, vEmissiveMapUv);',
        'totalEmissiveRadiance *= (glowMask.r + glowHalo * glowMask.g) * step(glowCos, dot(normalize(vGlowAt), glowDir));',
      ].join('\n'));
  };
}

const hexBytes = (hex: string): [number, number, number] => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${url}`));
    img.src = url;
  });
}

export class DiceStage {
  private readonly host: HTMLElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 500);
  private readonly sun = new DirectionalLight(0xffffff, 2.2);
  private readonly floor = new Mesh(new PlaneGeometry(1, 1), new ShadowMaterial({ opacity: 0.35 }));
  private readonly set: Promise<DiceSet>;
  private readonly shared: Promise<{ normal: Texture; noise: Texture }>;
  private readonly geometries = new Map<ModelKind, Promise<BufferGeometry>>();
  /** Number maps of the current theme only: a theme switch disposes the previous theme's. */
  private readonly numbers = new Map<TextureKind, Promise<NumberMaps>>();
  private numbersTheme: DiceThemeId | null = null;
  private readonly owned: { dispose(): void }[] = [];
  private bounds: Bounds = { width: 1, depth: 1 };
  private active: Active | null = null;
  private raf = 0;
  private token = 0;
  private disposed = false;

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new WebGLRenderer({ alpha: true, antialias: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    const canvas = this.renderer.domElement;
    Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', transition: `opacity ${REDUCED_FADE}s linear` });
    host.appendChild(canvas);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    this.scene.add(this.sun, this.sun.target, this.floor);

    this.set = fetch(`${SET}default.json`).then(r => {
      if (!r.ok) throw new Error('Dice set missing');
      return r.json() as Promise<DiceSet>;
    });
    void this.set.then(t => loadDiceSounds(Object.values(t.resources.sounds).map(p => SET + p))).catch(() => undefined);
    const loader = new TextureLoader();
    void loader.loadAsync(`${ROOT}common/environment.jpg`).then(env => {
      env.mapping = EquirectangularReflectionMapping;
      env.colorSpace = SRGBColorSpace;
      const pmrem = new PMREMGenerator(this.renderer);
      const target = this.own(pmrem.fromEquirectangular(env));
      pmrem.dispose();
      env.dispose();
      if (!this.disposed) this.scene.environment = target.texture;
    }).catch(() => undefined); // without the environment the dice are just lit by the sun
    this.shared = this.set.then(async t => {
      const props = (t as unknown as Record<string, DieConfig>).d20.materials.default.properties;
      const [normal, noise] = await Promise.all([
        loader.loadAsync(SET + t.resources.textures[props.bumpTexture]),
        loader.loadAsync(SET + t.resources.textures[props.dissolveTexture]),
      ]);
      normal.flipY = false; // glTF texture coordinates
      noise.wrapS = noise.wrapT = RepeatWrapping;
      noise.repeat.set(4, 4);
      noise.channel = 1; // the second UV set is a small per-die projection: the dissolve spreads over the whole die
      return { normal: this.own(normal), noise: this.own(noise) };
    });

    window.addEventListener('resize', this.resize);
    this.resize();
  }

  /** Throw the planned dice; resolves once the throw has started (rejects if assets fail to load). */
  async play(t: DiceThrow): Promise<void> {
    const token = ++this.token;
    this.stop();
    const set = await this.set;
    if (token !== this.token || this.disposed) return;
    const configs = set as unknown as Record<string, DieConfig>;
    const look = DICE_THEMES[t.theme];
    if (this.numbersTheme !== t.theme) {
      this.dropNumbers();
      this.numbersTheme = t.theme;
    }
    const [shared, geometries, numbers] = await Promise.all([
      this.shared,
      Promise.all(t.bodies.map(b => this.geometry(b.model, set, configs))),
      Promise.all(t.bodies.map(b => this.numberMaps(b.texture, set, configs, t.theme))),
    ]);
    if (token !== this.token || this.disposed) return;

    this.resize();
    const rec = simulateThrow(t.bodies.map(b => b.model), this.bounds, t.seed);
    const meshes = t.bodies.map((b, i) => {
      const material = new MeshStandardMaterial({
        map: numbers[i].map,
        metalness: look.metallic,
        roughness: look.roughness,
        normalMap: shared.normal,
        normalScale: new Vector2(look.normalScale, look.normalScale),
        emissive: new Color(look.numberHighlightColor),
        emissiveMap: numbers[i].glow,
        emissiveIntensity: 0,
        alphaMap: shared.noise,
        alphaTest: CUT_REST,
      });
      glowOnlyToward(material, dieShape(b.model).dirs[b.face], b.model === 'd4');
      const mesh = new Mesh(geometries[i], material);
      mesh.castShadow = true;
      this.scene.add(mesh);
      return mesh;
    });
    const reduced = t.reducedMotion;
    this.active = {
      rec, meshes,
      turns: t.bodies.map((b, i) => symmetryRotation(dieShape(b.model), b.face, rec.landed[i])),
      kept: t.bodies.map(b => b.kept),
      reduced,
      phase: 'roll', t: 0, phaseAt: 0, last: null, nextImpact: 0, lastSound: -1,
      onSettle: t.onSettle, onDone: t.onDone,
    };
    const canvas = this.renderer.domElement;
    if (reduced) {
      // no tumble: the dice appear at rest with a short fade, and one soft knock stands in for the clatter
      canvas.style.opacity = '0';
      this.active.t = (rec.frames - 1) * rec.step;
      this.active.nextImpact = rec.impacts.length;
      playDiceCollision(0.5);
      requestAnimationFrame(() => { canvas.style.opacity = '1'; });
    } else {
      canvas.style.opacity = '1';
    }
    this.raf = requestAnimationFrame(this.frame);
  }

  /** Cancel the current throw and clear the dice. */
  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    const a = this.active;
    this.active = null;
    if (!a) return;
    for (const m of a.meshes) {
      this.scene.remove(m);
      m.material.dispose();
    }
    this.renderer.clear();
  }

  /** Stop the current throw and also abandon a play() still loading assets. */
  cancel(): void {
    // not inside stop(): play() calls stop() after taking its own token
    this.token++;
    this.stop();
  }

  dispose(): void {
    if (this.disposed) return;
    this.cancel();
    this.disposed = true;
    this.dropNumbers();
    window.removeEventListener('resize', this.resize);
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
    this.floor.geometry.dispose();
    this.floor.material.dispose();
    this.sun.shadow.map?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  /** Registers a GPU resource for dispose(); one that arrives after dispose() is released at once. */
  private own<T extends { dispose(): void }>(x: T): T {
    if (this.disposed) x.dispose();
    else this.owned.push(x);
    return x;
  }

  private geometry(model: ModelKind, set: DiceSet, configs: Record<string, DieConfig>): Promise<BufferGeometry> {
    let g = this.geometries.get(model);
    if (!g) {
      const url = SET + set.resources.models[configs[model].modelFile];
      g = new GLTFLoader().loadAsync(url).then(gltf => {
        let geometry: BufferGeometry | null = null;
        gltf.scene.traverse(o => {
          if (o instanceof Mesh) {
            geometry ??= o.geometry as BufferGeometry;
            (o.material as MeshStandardMaterial).dispose();
          }
        });
        if (!geometry) throw new Error(`No mesh in ${url}`);
        const c = dieShape(model).center;
        return this.own((geometry as BufferGeometry).translate(-c[0], -c[1], -c[2]));
      });
      this.geometries.set(model, g);
      g.catch(() => this.geometries.delete(model));
    }
    return g;
  }

  /** Disposes every cached number map, including ones still loading (they are released when they arrive). */
  private dropNumbers(): void {
    for (const n of this.numbers.values()) void n.then(m => { m.map.dispose(); m.glow.dispose(); }, () => undefined);
    this.numbers.clear();
    this.numbersTheme = null;
  }

  /**
   * The grayscale number texture (black numbers on white) becomes a colour map (the theme's albedoColor body,
   * numberColor numbers) and an emissive mask that, limited to the result by glowOnlyToward, lights the rolled
   * number in numberHighlightColor once the dice settle: the mask in red, its blur (the face halo) in green.
   */
  private numberMaps(kind: TextureKind, set: DiceSet, configs: Record<string, DieConfig>, theme: DiceThemeId): Promise<NumberMaps> {
    let n = this.numbers.get(kind);
    if (!n) {
      const p = configs[kind].materials.default.properties;
      const look = DICE_THEMES[theme];
      n = loadImage(SET + set.resources.textures[p.numberTexture]).then(img => {
        const w = img.naturalWidth, h = img.naturalHeight;
        const make = () => Object.assign(document.createElement('canvas'), { width: w, height: h });
        const src = make().getContext('2d', { willReadFrequently: true })!;
        src.drawImage(img, 0, 0);
        const gray = src.getImageData(0, 0, w, h).data;
        const colour = make(), mask = make();
        const cctx = colour.getContext('2d')!, mctx = mask.getContext('2d')!;
        const cd = cctx.createImageData(w, h), md = mctx.createImageData(w, h);
        const body = hexBytes(look.albedoColor), ink = hexBytes(look.numberColor);
        for (let i = 0; i < gray.length; i += 4) {
          const m = 1 - gray[i] / 255;
          for (let k = 0; k < 3; k++) {
            cd.data[i + k] = body[k] + (ink[k] - body[k]) * m;
            md.data[i + k] = 255 * m;
          }
          cd.data[i + 3] = md.data[i + 3] = 255;
        }
        cctx.putImageData(cd, 0, 0);
        mctx.putImageData(md, 0, 0);
        const blur = make().getContext('2d', { willReadFrequently: true })!;
        blur.filter = `blur(${FACE_HALO_BLUR}px)`;
        blur.drawImage(mask, 0, 0);
        const halo = blur.getImageData(0, 0, w, h).data;
        // gamma-encoded so the sRGB decode on sampling gives back the blur's linear falloff
        for (let i = 1; i < halo.length; i += 4) md.data[i] = 255 * (halo[i] / 255) ** (1 / 2.2);
        mctx.putImageData(md, 0, 0);
        const anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        const tex = (c: HTMLCanvasElement) => {
          const t = new CanvasTexture(c);
          t.colorSpace = SRGBColorSpace;
          t.flipY = false; // glTF texture coordinates
          t.anisotropy = anisotropy;
          return t;
        };
        return { map: tex(colour), glow: tex(mask) };
      });
      this.numbers.set(kind, n);
      const mine = n;
      n.catch(() => { if (this.numbers.get(kind) === mine) this.numbers.delete(kind); });
    }
    return n;
  }

  /** Fit the tray to the window: dice about 45 CSS px across per world unit, walls just inside the edges. */
  private readonly resize = (): void => {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    const ppu = Math.min(56, Math.max(34, Math.min(w, h) / 14));
    const viewW = w / ppu, viewD = h / ppu;
    // keep the tray while a throw plays: its walls are baked into the recording
    if (!this.active) this.bounds = { width: Math.max(8, viewW - 1.2), depth: Math.max(8, viewD - 1.2) };
    const half = Math.tan((FOV * Math.PI) / 360);
    const height = Math.max(this.bounds.depth + 1.2, (this.bounds.width + 1.2) * (h / w)) / 2 / half;
    this.camera.aspect = w / h;
    this.camera.position.set(0, height, 0);
    this.camera.up.set(0, 0, -1);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();

    const span = Math.max(this.bounds.width, this.bounds.depth) + 6;
    this.floor.scale.set(span, span, 1);
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -span / 2;
    s.right = s.top = span / 2;
    s.near = 1;
    s.far = 120;
    s.updateProjectionMatrix();
    this.sun.position.set(-0.35 * 40, 40, -0.25 * 40);
    if (!this.active) this.renderer.clear();
  };

  private readonly frame = (now: number): void => {
    const a = this.active;
    if (!a) return;
    const dt = a.last === null ? 0 : Math.min(0.1, (now - a.last) / 1000);
    a.last = now;
    a.t += dt;
    const { rec } = a;
    const end = (rec.frames - 1) * rec.step;

    if (a.phase === 'roll') {
      this.pose(a, Math.min(a.t, end));
      while (a.nextImpact < rec.impacts.length && rec.impacts[a.nextImpact].t <= a.t) {
        const hit = rec.impacts[a.nextImpact++];
        if (a.t - a.lastSound < SOUND_GAP) continue;
        a.lastSound = a.t;
        playDiceCollision(hit.speed / LOUD_IMPACT);
      }
      if (a.t >= end) {
        a.phase = 'hold';
        a.phaseAt = a.t;
        a.onSettle();
      }
    }
    if (a.phase === 'hold') {
      const k = a.reduced ? 1 : Math.min(1, (a.t - a.phaseAt) / GLOW_IN);
      a.meshes.forEach((m, i) => { m.material.emissiveIntensity = a.kept[i] ? GLOW * k : 0; });
      if (a.t - a.phaseAt >= HOLD) {
        a.phase = 'out';
        a.phaseAt = a.t;
        if (a.reduced) this.renderer.domElement.style.opacity = '0';
      }
    }
    if (a.phase === 'out') {
      const p = (a.t - a.phaseAt) / (a.reduced ? REDUCED_FADE : DISSOLVE);
      if (!a.reduced) {
        const cut = CUT_REST + (CUT_GONE - CUT_REST) * Math.min(1, p);
        for (const m of a.meshes) m.material.alphaTest = cut;
      }
      if (p >= 1) {
        const done = a.onDone;
        this.stop();
        done();
        return;
      }
    }
    this.renderer.render(this.scene, this.camera);
    this.raf = requestAnimationFrame(this.frame);
  };

  /** Place every die at time t of the recording (interpolated), turned to show its rolled face. */
  private pose(a: Active, t: number): void {
    const { rec } = a;
    const f = t / rec.step;
    const i = Math.min(rec.frames - 1, Math.floor(f));
    const j = Math.min(rec.frames - 1, i + 1);
    const u = f - i;
    const P = rec.poses;
    const qa = new Quaternion(), qb = new Quaternion();
    a.meshes.forEach((m, b) => {
      const o1 = (i * rec.bodies + b) * 7, o2 = (j * rec.bodies + b) * 7;
      m.position.set(P[o1] + (P[o2] - P[o1]) * u, P[o1 + 1] + (P[o2 + 1] - P[o1 + 1]) * u, P[o1 + 2] + (P[o2 + 2] - P[o1 + 2]) * u);
      qa.set(P[o1 + 3], P[o1 + 4], P[o1 + 5], P[o1 + 6]);
      qb.set(P[o2 + 3], P[o2 + 4], P[o2 + 5], P[o2 + 6]);
      m.quaternion.copy(qa.slerp(qb, u)).multiply(a.turns[b]);
    });
  }
}
