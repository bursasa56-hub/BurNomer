/** Game SFX via Web Audio API: buffers are decoded once, playback starts with
 *  ~zero latency (HTMLAudioElement had visible startup delay in iOS WebView).
 *  The AudioContext is created/resumed inside user gestures — haptic() calls
 *  unlockSounds() on every tap. */
import clickUrl from './assets/sounds/click.wav';
import spinStartUrl from './assets/sounds/spin-start.wav';
import revealUrl from './assets/sounds/reveal.wav';
import rareUrl from './assets/sounds/rare.wav';
import legendaryUrl from './assets/sounds/legendary.wav';
import sellUrl from './assets/sounds/sell.wav';
import buyUrl from './assets/sounds/buy.wav';
import errorUrl from './assets/sounds/error.wav';

export type SoundName = 'click' | 'spinStart' | 'reveal' | 'rare' | 'legendary' | 'sell' | 'buy' | 'error';

const URLS: Record<SoundName, string> = {
  click: clickUrl,
  spinStart: spinStartUrl,
  reveal: revealUrl,
  rare: rareUrl,
  legendary: legendaryUrl,
  sell: sellUrl,
  buy: buyUrl,
  error: errorUrl,
};

let ctx: AudioContext | null = null;
let unlocked = false;
const buffers = new Map<SoundName, AudioBuffer>();

function getCtx(): AudioContext {
  if (!ctx) {
    const AC: typeof AudioContext =
      window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC();
  }
  return ctx;
}

/** Create + resume the context and decode all SFX buffers. Call from user
 *  gestures (iOS requires it); safe to call repeatedly. */
export function unlockSounds(): void {
  try {
    const c = getCtx();
    if (c.state === 'suspended') void c.resume();
    if (unlocked) return;
    unlocked = true;
    void (async () => {
      for (const name of Object.keys(URLS) as SoundName[]) {
        if (buffers.has(name)) continue;
        try {
          const res = await fetch(URLS[name]);
          const arr = await res.arrayBuffer();
          buffers.set(name, await c.decodeAudioData(arr));
        } catch {
          // ignore decode failures
        }
      }
    })();
  } catch {
    // ignore
  }
}

/** Fire-and-forget SFX playback with instant start */
export function playSound(name: SoundName, volume = 1): void {
  try {
    unlockSounds();
    const buf = buffers.get(name);
    if (!buf) return;
    const c = getCtx();
    const src = c.createBufferSource();
    src.buffer = buf;
    const g = c.createGain();
    g.gain.value = Math.max(0, Math.min(1, volume));
    src.connect(g).connect(c.destination);
    src.start();
  } catch {
    // ignore
  }
}

// --- Spinning reel: one file per cooldown length (2.5s..10s), lazy-loaded ---

const reelLoaders = import.meta.glob('./assets/sounds/reel-*.wav') as Record<
  string,
  () => Promise<{ default: string }>
>;

const reelBuffers = new Map<number, AudioBuffer>();
let playingReel: AudioBufferSourceNode | null = null;

/** Decode the matching reel file early (call when stats load) */
export async function preloadReelSound(cooldownMs: number): Promise<void> {
  try {
    if (reelBuffers.has(cooldownMs)) return;
    const loader = reelLoaders[`./assets/sounds/reel-${cooldownMs}.wav`];
    if (!loader) return;
    const mod = await loader();
    const res = await fetch(mod.default);
    const arr = await res.arrayBuffer();
    reelBuffers.set(cooldownMs, await getCtx().decodeAudioData(arr));
  } catch {
    // ignore
  }
}

/** Play the reel ticks for exactly this spin length. Call from the spin tap
 *  handler; the buffer should be preloaded via preloadReelSound(). */
export function playReelSound(cooldownMs: number, volume = 0.35): void {
  try {
    unlockSounds();
    const buf = reelBuffers.get(cooldownMs);
    if (!buf) return;
    const c = getCtx();
    stopReelSound();
    const src = c.createBufferSource();
    src.buffer = buf;
    const g = c.createGain();
    g.gain.value = Math.max(0, Math.min(1, volume));
    src.connect(g).connect(c.destination);
    src.onended = () => {
      if (playingReel === src) playingReel = null;
    };
    src.start();
    playingReel = src;
  } catch {
    // ignore
  }
}

/** Stop any playing reel audio (error paths / early reset) */
export function stopReelSound(): void {
  try {
    playingReel?.stop();
    playingReel = null;
  } catch {
    // ignore
  }
}
