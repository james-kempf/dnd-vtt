// Detects the square grid printed on a battlemap so a new map's cell size and offset can be set
// automatically. The core (detectGrid) works on raw RGBA pixels with no DOM, so tools/grid-detect-bench.ts
// can run it under Node against real maps; detectMapGrid is the thin browser wrapper.
//
// Method: thin grid lines show up as narrow ridges (dark or light) that repeat at a fixed spacing across
// the whole map. Per axis we sum a clipped ridge response into a 1-D profile, high-pass it, and take its
// autocorrelation; the X and Y autocorrelations are averaged (square cells share one period) and the
// fundamental is picked with a harmonic check (so half or double the cell size loses). A comb fit then
// refines the period to sub-pixel precision and finds each axis's phase (the line positions).

/** Cell size and line origin in image pixels: lines sit at offsetX + k·gridPx and offsetY + k·gridPx. */
export interface GridGuess { gridPx: number; offsetX: number; offsetY: number; confidence: number }

export interface Pixels { data: ArrayLike<number>; width: number; height: number }

/** Longest side the map is downscaled to before analysis (keeps detection fast on huge maps). */
export const ANALYSIS_MAX_SIDE = 2048;
/** Smallest and largest cell sizes considered, in original image pixels. */
const MIN_CELL = 12;
const MAX_CELL = 400;
/** Never below this in analysis pixels: under it lines blur together. */
const MIN_PERIOD = 6;
/**
 * Acceptance thresholds, tuned on tools/grid-detect-bench.ts (real maps, gridded and gridless): the harmonic
 * score of the winning period, its autocorrelation on each axis on its own, and how cleanly each axis's
 * folded profile peaks (so the offset is well defined).
 */
const MIN_HARMONIC = 0.25;
const MIN_AXIS_ACF = 0.3;
const MIN_PEAK_SNR = 2.5;
/**
 * Second way to pass the per-axis check: a weaker autocorrelation is enough when both folded profiles peak
 * sharply. Thick walls drawn along grid lines (dungeon maps) add strong, irregularly spaced ridges that
 * swamp one axis's autocorrelation while the fold at the period still peaks clearly; gridless art that
 * folds sharply by chance shows no autocorrelation at all.
 */
const MIN_AXIS_ACF_SHARP = 0.12;
const SHARP_PEAK_SNR = 6;

/** Size to draw the map at for analysis (never upscales). */
export function analysisSize(w: number, h: number): { w: number; h: number } {
  const s = Math.min(1, ANALYSIS_MAX_SIDE / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/**
 * Downscales a W×H map to w×h, fed the source's opaque RGBA rows top to bottom in any number of strips.
 * The browser streams a big map through a small canvas with it and the bench runs the same code, so both
 * analyse identical pixels (a canvas's own resampling differs between browsers). The filter is
 * Mitchell-Netravali, what ImageMagick's -resize used when the thresholds were tuned; a box filter at a
 * fractional ratio beats thin lines into a false periodic pattern. Only luminance (all the detector reads)
 * is kept, returned as grey RGBA.
 */
export function createDownscaler(W: number, H: number, w: number, h: number) {
  const tx = filterTaps(W, w), ty = filterTaps(H, h);
  const lum = new Float32Array(w * h);
  const src = new Float32Array(W), row = new Float32Array(w);
  let y = 0, j0 = 0;
  return {
    /** Adds the next `rows` source rows (RGBA, W pixels each). */
    add(data: ArrayLike<number>, rows: number) {
      for (let r = 0; r < rows && y < H; r++, y++) {
        for (let x = 0, p = r * W * 4; x < W; x++, p += 4) src[x] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
        for (let i = 0; i < w; i++) {
          const t = tx[i];
          let v = 0;
          for (let k = 0; k < t.w.length; k++) v += t.w[k] * src[t.start + k];
          row[i] = v;
        }
        // Output rows whose taps include source row y (tap windows move monotonically down the image).
        while (j0 < h && ty[j0].start + ty[j0].w.length <= y) j0++;
        for (let j = j0; j < h && ty[j].start <= y; j++) {
          const wt = ty[j].w[y - ty[j].start], o = j * w;
          for (let i = 0; i < w; i++) lum[o + i] += wt * row[i];
        }
      }
    },
    result(): Pixels {
      const data = new Float32Array(w * h * 4);
      for (let i = 0, p = 0; i < w * h; i++, p += 4) {
        const v = Math.max(0, Math.min(255, lum[i]));
        data[p] = data[p + 1] = data[p + 2] = v;
        data[p + 3] = 255;
      }
      return { data, width: w, height: h };
    },
  };
}

/** Normalised Mitchell-Netravali (B = C = 1/3) weights per output pixel, resampling n source pixels to m. */
function filterTaps(n: number, m: number): { start: number; w: Float64Array }[] {
  const scale = Math.max(1, n / m), support = 2 * scale;
  const mitchell = (t: number) => {
    const x = Math.abs(t);
    if (x < 1) return (7 * x ** 3 - 12 * x ** 2 + 16 / 3) / 6;
    if (x < 2) return ((-7 / 3) * x ** 3 + 12 * x ** 2 - 20 * x + 32 / 3) / 6;
    return 0;
  };
  const taps: { start: number; w: Float64Array }[] = [];
  // Same size: copy (the cubic would blur slightly, and ImageMagick leaves the image alone too).
  if (n === m) {
    for (let j = 0; j < m; j++) taps.push({ start: j, w: Float64Array.of(1) });
    return taps;
  }
  for (let j = 0; j < m; j++) {
    const centre = ((j + 0.5) * n) / m;
    const start = Math.max(0, Math.floor(centre - support + 0.5)), stop = Math.min(n, Math.floor(centre + support + 0.5));
    const w = new Float64Array(Math.max(1, stop - start));
    let sum = 0;
    for (let i = start; i < stop; i++) sum += w[i - start] = mitchell((i + 0.5 - centre) / scale);
    if (sum) for (let k = 0; k < w.length; k++) w[k] /= sum;
    taps.push({ start, w });
  }
  return taps;
}

/**
 * Result on the analysis image: the period, one line position per axis (near the middle), the weaker axis's
 * autocorrelation at the period as confidence (0..1), and the harmonic score.
 */
export interface RawGrid { period: number; lineX: number; lineY: number; confidence: number; harmonic: number }

/**
 * Finds a square grid in `img`. `scale` is analysis-pixels per original pixel (1 when not downscaled),
 * used only to bound the cell size search. Returns null unless a grid is clearly present on both axes.
 */
export function detectGrid(img: Pixels, scale = 1): RawGrid | null {
  const { width: W, height: H } = img;
  const minP = Math.max(MIN_PERIOD, MIN_CELL * scale);
  if (W < minP * 4 || H < minP * 4) return null;

  const { colProfile, rowProfile } = ridgeProfiles(img);
  // Undownscaled JPEGs carry an 8px block pattern that would otherwise read as a grid.
  const zx = highPass(scale === 1 ? notch(colProfile, 8) : colProfile);
  const zy = highPass(scale === 1 ? notch(rowProfile, 8) : rowProfile);

  // Lags up to 40% of each side. A period must fit on both axes and have 3 multiples in range on one,
  // i.e. the map is at least ~3 cells across its short side and ~8 across its long side.
  const maxLagX = Math.floor(W / 2.5), maxLagY = Math.floor(H / 2.5);
  const maxP = Math.min(MAX_CELL * scale, maxLagX, maxLagY, Math.max(maxLagX, maxLagY) / 3);
  if (maxP <= minP) return null;
  const ax = autocorr(zx, maxLagX), ay = autocorr(zy, maxLagY);
  // Square cells: X and Y share the period, so average their autocorrelations where both exist.
  const acf = (L: number): number | null => {
    const vx = L < maxLagX ? interp(ax, L) : null, vy = L < maxLagY ? interp(ay, L) : null;
    if (vx === null) return vy;
    if (vy === null) return vx;
    return (vx + vy) / 2;
  };

  // Harmonic sieve: a true period P correlates at every multiple kP and not in between. A multiple (2P, 3P…)
  // also hits peaks at its multiples, but its subdivisions (P, 2P for L = 3P…) are peaks too, so subtracting the
  // strongest subdivision cancels it; a fraction of P lands half its multiples in valleys. Subdivisions below
  // the smallest cell are checked too, so JPEG's 8px block pattern cannot pose as a 16/24/40px grid.
  let L0 = -1, best = -Infinity;
  for (let L = minP; L <= maxP; L += 0.05) {
    let on = 0, n = 0;
    for (let k = 1; k <= 10; k++) { const v = acf(k * L); if (v === null) break; on += v; n++; }
    if (n < 3) continue;
    on /= n;
    let off = 0;
    for (let d = 2; d <= 10 && L / d >= 4; d++) {
      let s = 0, m = 0;
      for (let k = 0; k < 10; k++) {
        for (let j = 1; j < d; j++) { const v = acf((k + j / d) * L); if (v !== null) { s += v; m++; } }
      }
      if (m) off = Math.max(off, s / m);
    }
    const score = on - off;
    if (score > best) { best = score; L0 = L; }
  }
  if (L0 < 0 || best < MIN_HARMONIC) return null;

  // Sub-pixel refinement of the shared period over the whole profile, then each axis's line position.
  let bestP = L0, bestC = -Infinity;
  let fx = comb(zx, L0), fy = comb(zy, L0);
  for (let P = L0 - 0.5; P <= L0 + 0.5; P += 0.01) {
    const cx = comb(zx, P), cy = comb(zy, P);
    if (cx.peak + cy.peak > bestC) { bestC = cx.peak + cy.peak; bestP = P; fx = cx; fy = cy; }
  }
  // Each axis must show the grid by itself: art that happens to repeat along one axis is not a grid.
  const confidence = Math.min(interp(ax, bestP), interp(ay, bestP));
  const snr = Math.min(fx.snr, fy.snr);
  const axesOk = confidence >= MIN_AXIS_ACF || (confidence >= MIN_AXIS_ACF_SHARP && snr >= SHARP_PEAK_SNR);
  if (!axesOk || snr < MIN_PEAK_SNR) return null;
  // Report the line nearest each axis's middle: the period's residual error grows with distance from there.
  const near = (phase: number, mid: number) => phase + Math.round((mid - phase) / bestP) * bestP;
  return { period: bestP, lineX: near(fx.phase, W / 2), lineY: near(fy.phase, H / 2), confidence, harmonic: best };
}

/**
 * Maps a result on the downscaled analysis image back to original pixels, snapping the cell size to a
 * whole pixel (or to an exact divisor of the map size) when the measurement is that close.
 */
export function toOriginal(g: RawGrid, sx: number, sy: number, origW: number, origH: number): GridGuess {
  const raw = g.period * (1 / sx + 1 / sy) / 2;
  const tol = Math.max(0.08, raw * 0.0015);
  let cell = Math.round(raw * 100) / 100;
  const candidates = [Math.round(raw), origW / Math.round(origW / raw), origH / Math.round(origH / raw)];
  for (const c of candidates) if (Math.abs(c - raw) <= tol) { cell = Math.round(c * 100) / 100; break; }
  // A line centred on analysis pixel i sits at canvas x = i + 0.5; the offset is that line wrapped into [0, cell).
  const wrap = (v: number) => {
    const o = Math.round((((v % cell) + cell) % cell) * 10) / 10;
    return o >= cell ? 0 : o;
  };
  return { gridPx: cell, offsetX: wrap((g.lineX + 0.5) / sx), offsetY: wrap((g.lineY + 0.5) / sy), confidence: g.confidence };
}

/**
 * Loads an image URL and detects its grid, in original image pixels.
 * Decodes the file bytes with createImageBitmap and no colour conversion, so the pixels are the file's own
 * values (as tools/grid-detect-bench.ts reads them with ImageMagick), not an <img> rendering that the
 * browser may colour-manage to the current display's profile. The map is copied out unscaled in strips,
 * flattened onto white as in the bench, and downscaled by createDownscaler rather than by the canvas.
 */
export async function detectMapGrid(url: string): Promise<GridGuess | null> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Map fetch failed (${res.status})`);
  const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', imageOrientation: 'from-image' });
  try {
    const W = bmp.width, H = bmp.height;
    const { w, h } = analysisSize(W, H);
    // Strips of about 4M pixels keep the readback canvas small on huge maps.
    const strip = Math.max(1, Math.min(H, Math.floor(4_000_000 / W)));
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = strip;
    const ctx = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
    if (!ctx) return null;
    ctx.fillStyle = '#fff';
    const down = createDownscaler(W, H, w, h);
    for (let y = 0; y < H; y += strip) {
      const rows = Math.min(strip, H - y);
      ctx.fillRect(0, 0, W, rows);
      ctx.drawImage(bmp, 0, y, W, rows, 0, 0, W, rows);
      down.add(ctx.getImageData(0, 0, W, rows).data, rows);
    }
    const g = detectGrid(down.result(), Math.min(w / W, h / H));
    return g && toOriginal(g, w / W, h / H, W, H);
  } finally {
    bmp.close();
  }
}

// ---------- internals ----------

/**
 * Per column (and per row) sum of a ridge response: how much a pixel stands out from its neighbours 1–2px
 * either side across the line. Each response is clipped at a high percentile so strong art edges cannot
 * outweigh a faint grid that is present on every row.
 */
function ridgeProfiles(img: Pixels) {
  const { data, width: W, height: H } = img;
  const L = new Float32Array(W * H);
  for (let i = 0, p = 0; i < W * H; i++, p += 4) L[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];

  const rx = new Float32Array(W * H), ry = new Float32Array(W * H);
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const i = y * W + x, c = 2 * L[i];
      rx[i] = Math.max(Math.abs(c - L[i - 1] - L[i + 1]), Math.abs(c - L[i - 2] - L[i + 2]) / 2);
      ry[i] = Math.max(Math.abs(c - L[i - W] - L[i + W]), Math.abs(c - L[i - 2 * W] - L[i + 2 * W]) / 2);
    }
  }
  const clip = Math.max(4, percentile(rx, 0.9), percentile(ry, 0.9));
  const colProfile = new Float64Array(W), rowProfile = new Float64Array(H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      colProfile[x] += Math.min(clip, rx[i]);
      rowProfile[y] += Math.min(clip, ry[i]);
    }
  }
  return { colProfile, rowProfile };
}

function percentile(a: Float32Array, q: number): number {
  // Sampled: exact order statistics on millions of pixels are not needed for a clip level.
  const step = Math.max(1, Math.floor(a.length / 20000));
  const s: number[] = [];
  for (let i = 0; i < a.length; i += step) s.push(a[i]);
  s.sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
}

/** Removes the local baseline (keeps only narrow peaks), lightly smooths, and standardises the profile. */
function highPass(p: Float64Array): Float64Array {
  const n = p.length, K = 4;
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + p[i];
  const hp = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - K), b = Math.min(n, i + K + 1);
    hp[i] = p[i] - (prefix[b] - prefix[a]) / (b - a);
  }
  // Trim the first/last few samples: the ridge filter is undefined there and image borders are edges.
  for (let i = 0; i < Math.min(n, 3); i++) { hp[i] = 0; hp[n - 1 - i] = 0; }
  const z = new Float64Array(n);
  for (let i = 0; i < n; i++) z[i] = 0.25 * (hp[i - 1] ?? hp[i]) + 0.5 * hp[i] + 0.25 * (hp[i + 1] ?? hp[i]);
  let mean = 0;
  for (let i = 0; i < n; i++) mean += z[i];
  mean /= n;
  let sd = 0;
  for (let i = 0; i < n; i++) { z[i] -= mean; sd += z[i] * z[i]; }
  // Unit variance, so the X and Y combs (summed over different line lengths) weigh equally.
  sd = Math.sqrt(sd / n) || 1;
  for (let i = 0; i < n; i++) z[i] /= sd;
  return z;
}

/** Removes the component of `p` that repeats every `q` samples (its mean at each phase). */
function notch(p: Float64Array, q: number): Float64Array {
  const sum = new Float64Array(q), cnt = new Float64Array(q);
  let total = 0;
  for (let i = 0; i < p.length; i++) { sum[i % q] += p[i]; cnt[i % q]++; total += p[i]; }
  const mean = total / p.length;
  const out = new Float64Array(p.length);
  for (let i = 0; i < p.length; i++) out[i] = p[i] - (sum[i % q] / cnt[i % q] - mean);
  return out;
}

/** Unbiased, normalised autocorrelation for lags 0..maxLag. */
function autocorr(z: Float64Array, maxLag: number): Float64Array {
  const n = z.length;
  let e = 0;
  for (let i = 0; i < n; i++) e += z[i] * z[i];
  const out = new Float64Array(maxLag + 1);
  if (e === 0) return out;
  for (let L = 0; L <= maxLag; L++) {
    let s = 0;
    for (let i = 0; i + L < n; i++) s += z[i] * z[i + L];
    out[L] = (s / (n - L)) / (e / n);
  }
  return out;
}

function interp(z: Float64Array, x: number): number {
  const i = Math.floor(x), f = x - i;
  return z[i] * (1 - f) + (z[i + 1] ?? 0) * f;
}

/**
 * Folds the profile at period P: mean profile value at each phase (0.25px steps). Returns the best phase,
 * its height, and how far it stands above the other phases (peak minus median, over the spread).
 */
function comb(z: Float64Array, P: number): { phase: number; peak: number; snr: number } {
  const n = z.length;
  const steps = Math.max(4, Math.floor(P * 4));
  const fold = new Float64Array(steps);
  for (let s = 0; s < steps; s++) {
    const phase = (s / steps) * P;
    let sum = 0, cnt = 0;
    for (let x = phase; x < n - 1; x += P) { sum += interp(z, x); cnt++; }
    fold[s] = cnt ? sum / cnt : 0;
  }
  let bi = 0;
  for (let s = 1; s < steps; s++) if (fold[s] > fold[bi]) bi = s;
  // Spread of the fold away from the peak (±2px excluded), as a robust noise level.
  const away: number[] = [];
  for (let s = 0; s < steps; s++) {
    const d = Math.min(Math.abs(s - bi), steps - Math.abs(s - bi)) * (P / steps);
    if (d > 2) away.push(fold[s]);
  }
  away.sort((a, b) => a - b);
  const med = away[Math.floor(away.length / 2)] ?? 0;
  const mad = away.length ? away.map(v => Math.abs(v - med)).sort((a, b) => a - b)[Math.floor(away.length / 2)] : 0;
  // Parabolic sub-step peak position.
  const l = fold[(bi - 1 + steps) % steps], c = fold[bi], r = fold[(bi + 1) % steps];
  const den = l - 2 * c + r;
  const off = den < 0 ? 0.5 * (l - r) / den : 0;
  const phase = ((((bi + off) / steps) * P) % P + P) % P;
  return { phase, peak: c, snr: (c - med) / (1.4826 * mad + 1e-9) };
}
