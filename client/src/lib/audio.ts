// Sound: dice collision samples (with a synthesized fallback clatter) and looping soundboard tracks.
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

const diceBuffers = new Map<string, AudioBuffer | Promise<void>>();

/** Fetch and decode the dice collision samples once; a failed sample is simply never played. */
export function loadDiceSounds(urls: string[]): void {
  for (const url of urls) {
    if (diceBuffers.has(url)) continue;
    diceBuffers.set(url, fetch(url)
      .then(r => r.arrayBuffer())
      .then(b => audio().decodeAudioData(b))
      .then(buf => { diceBuffers.set(url, buf); })
      .catch(() => { diceBuffers.delete(url); }));
  }
}

/** One die impact: a random collision sample at `volume` (0..1) with a slight pitch wobble. */
export function playDiceCollision(volume: number): void {
  try {
    const c = audio();
    if (c.state === 'suspended') void c.resume().catch(() => undefined);
    const ready = [...diceBuffers.values()].filter((b): b is AudioBuffer => b instanceof AudioBuffer);
    if (ready.length === 0) return;
    const src = c.createBufferSource();
    src.buffer = ready[Math.floor(Math.random() * ready.length)];
    src.playbackRate.value = 1 + 0.04 * (Math.random() - 0.5);
    const gain = c.createGain();
    gain.gain.value = Math.min(1, Math.max(0, volume)) * 0.9 * masterVolume;
    src.connect(gain).connect(c.destination);
    src.onended = () => { src.disconnect(); gain.disconnect(); };
    src.start();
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
