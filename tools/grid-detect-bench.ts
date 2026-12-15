// Benchmark for the battlemap grid detector (client/src/vtt/gridDetect.ts) on real map images.
// Decodes each image with ImageMagick (`magick` on PATH) at full size, flattened onto white, downscales it
// with the same createDownscaler the browser uses (so both analyse identical pixels), runs the pure
// detector, and compares with a ground-truth JSON:
//   { "file.png": { "gridPx": 70, "offsetX": 0, "offsetY": 0 } | null, ... }   (null = no grid expected)
// Usage: npx tsx tools/grid-detect-bench.ts <mapsDir> <truth.json> [overlayDir]
// With overlayDir, writes a crop of each map with the detected grid drawn in red, for eyeballing.
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { analysisSize, createDownscaler, detectGrid, toOriginal, type GridGuess } from '../client/src/vtt/gridDetect';

type Truth = Record<string, { gridPx: number; offsetX: number; offsetY: number } | null>;
const [dir, truthFile, overlayDir] = process.argv.slice(2);
if (!dir || !truthFile) { console.error('usage: grid-detect-bench.ts <mapsDir> <truth.json> [overlayDir]'); process.exit(2); }
const truth: Truth = JSON.parse(readFileSync(truthFile, 'utf8'));
if (overlayDir) mkdirSync(overlayDir, { recursive: true });

const size = (f: string) => execFileSync('magick', ['identify', '-format', '%w %h', `${f}[0]`]).toString().trim().split(' ').map(Number);
const circDiff = (a: number, b: number, g: number) => { const d = Math.abs(a - b) % g; return Math.min(d, g - d); };

let pass = 0;
const rows: string[] = [];
for (const [file, want] of Object.entries(truth)) {
  const path = join(dir, file);
  const [W, H] = size(path);
  const { w, h } = analysisSize(W, H);
  const rgba = execFileSync('magick', [`${path}[0]`, '-background', 'white', '-flatten', '-depth', '8', 'rgba:-'], { maxBuffer: 2 ** 31 });
  const t0 = performance.now();
  const down = createDownscaler(W, H, w, h);
  down.add(rgba, H);
  const raw = detectGrid(down.result(), Math.min(w / W, h / H));
  const ms = performance.now() - t0;
  const got: GridGuess | null = raw && toOriginal(raw, w / W, h / H, W, H);

  let ok: boolean;
  if (!want) ok = got === null;
  else ok = !!got && Math.abs(got.gridPx - want.gridPx) <= Math.max(0.5, want.gridPx * 0.01)
    && circDiff(got.offsetX, want.offsetX, want.gridPx) <= Math.max(2, want.gridPx * 0.06)
    && circDiff(got.offsetY, want.offsetY, want.gridPx) <= Math.max(2, want.gridPx * 0.06);
  if (ok) pass++;
  const fmt = (g: { gridPx: number; offsetX: number; offsetY: number } | null) => g ? `${g.gridPx.toFixed(2)} @ (${g.offsetX.toFixed(1)}, ${g.offsetY.toFixed(1)})` : 'none';
  rows.push(`${ok ? 'PASS' : 'FAIL'}  ${file.padEnd(44)} ${`${W}x${H}`.padEnd(10)} expected ${fmt(want).padEnd(26)} got ${fmt(got).padEnd(26)} ${raw ? `conf ${raw.confidence.toFixed(2)} harm ${raw.harmonic.toFixed(2)}` : ''.padEnd(19)} ${ms.toFixed(0)}ms`);

  if (overlayDir && got) {
    const draw: string[] = [];
    for (let x = got.offsetX; x < W; x += got.gridPx) draw.push(`line ${x.toFixed(1)},0 ${x.toFixed(1)},${H}`);
    for (let y = got.offsetY; y < H; y += got.gridPx) draw.push(`line 0,${y.toFixed(1)} ${W},${y.toFixed(1)}`);
    const crop = `${Math.min(W, 500)}x${Math.min(H, 500)}+${Math.max(0, Math.floor(W / 2) - 250)}+${Math.max(0, Math.floor(H / 2) - 250)}`;
    execFileSync('magick', [`${path}[0]`, '-fill', 'none', '-stroke', 'red', '-strokewidth', '1', '-draw', draw.join(' '), '-crop', crop, '+repage', join(overlayDir, `${file}.png`)]);
  }
}
console.log(rows.join('\n'));
console.log(`\n${pass}/${rows.length} passed`);
process.exit(pass === rows.length ? 0 : 1);
