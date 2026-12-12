// Sound: synthesized dice clicks (no assets needed) and looping soundboard tracks.
let ctx: AudioContext | null = null;
const tracks = new Map<string, HTMLAudioElement>();
let masterVolume = 0.6;

function audio(): AudioContext {
  if (!ctx) ctx = new AudioContext();
  return ctx;
}

/** A short wooden clatter: filtered noise bursts, the same for every roll. */
export function playDiceClatter(count = 4): void {
  try {
    const c = audio();
    const now = c.currentTime;
    for (let i = 0; i < count; i++) {
      const t = now + i * 0.085 + Math.random() * 0.02;
      const len = 0.05;
      const buf = c.createBuffer(1, c.sampleRate * len, c.sampleRate);
      const data = buf.getChannelData(0);
      for (let j = 0; j < data.length; j++) data[j] = (Math.random() * 2 - 1) * Math.pow(1 - j / data.length, 3);
      const src = c.createBufferSource();
      src.buffer = buf;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1400 + Math.random() * 1200;
      bp.Q.value = 2.5;
      const gain = c.createGain();
      gain.gain.value = 0.35 * masterVolume;
      src.connect(bp).connect(gain).connect(c.destination);
      src.start(t);
    }
  } catch {
    /* audio is optional; never break a roll over it */
  }
}

export function playTrack(id: string, url: string, loop: boolean, volume = 0.6): void {
  let el = tracks.get(id);
  if (!el) {
    el = new Audio(url);
    tracks.set(id, el);
  }
  el.loop = loop;
  el.volume = Math.min(1, volume * masterVolume);
  el.currentTime = 0;
  void el.play().catch(() => undefined);
}

export function stopTrack(id: string): void {
  const el = tracks.get(id);
  if (el) { el.pause(); el.currentTime = 0; }
}

export function stopAll(): void {
  for (const el of tracks.values()) { el.pause(); el.currentTime = 0; }
}

export function setMasterVolume(v: number): void {
  masterVolume = Math.max(0, Math.min(1, v));
}
