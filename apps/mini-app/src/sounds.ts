/** Game SFX: tiny synthesized WAVs played via HTMLAudioElement.
 *  Sounds unlock on the first user gesture (iOS requires it) — the central
 *  tap-feedback point haptic() calls unlockSounds(). */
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

const audio = new Map<SoundName, HTMLAudioElement>();

function get(name: SoundName): HTMLAudioElement {
  let a = audio.get(name);
  if (!a) {
    a = new Audio(URLS[name]);
    a.preload = 'auto';
    audio.set(name, a);
  }
  return a;
}

let unlocked = false;

/** Preload every sound; call once from any user-gesture handler (iOS unlock) */
export function unlockSounds(): void {
  if (unlocked) return;
  unlocked = true;
  for (const name of Object.keys(URLS) as SoundName[]) {
    try {
      get(name).load();
    } catch {
      // ignore
    }
  }
}

/** Fire-and-forget SFX playback, safe to call from anywhere */
export function playSound(name: SoundName, volume = 1): void {
  try {
    unlockSounds();
    const a = get(name);
    a.currentTime = 0;
    a.volume = Math.max(0, Math.min(1, volume));
    void a.play().catch(() => {
      // autoplay not yet unlocked — ignore
    });
  } catch {
    // ignore
  }
}

// --- Spinning reel: one pre-generated file PER cooldown length (2.5s..10s),
// downloaded lazily on demand so the bundle stays small ---

const reelLoaders = import.meta.glob('./assets/sounds/reel-*.wav') as Record<
  string,
  () => Promise<{ default: string }>
>;

const reelCache = new Map<number, HTMLAudioElement>();

async function reelUrlFor(cooldownMs: number): Promise<string | null> {
  const loader = reelLoaders[`./assets/sounds/reel-${cooldownMs}.wav`];
  if (!loader) return null;
  const mod = await loader();
  return mod.default;
}

/** Resolve the matching reel file and warm the Audio element early
 *  (call when stats load — loading does not need a user gesture) */
export async function preloadReelSound(cooldownMs: number): Promise<void> {
  try {
    if (reelCache.has(cooldownMs)) return;
    const url = await reelUrlFor(cooldownMs);
    if (!url) return;
    const a = new Audio(url);
    a.preload = 'auto';
    a.load();
    reelCache.set(cooldownMs, a);
  } catch {
    // ignore
  }
}

/** Play the reel ticks for exactly this spin length. Call from the spin tap
 *  handler — the element must already be preloaded for iOS to allow playback. */
export function playReelSound(cooldownMs: number, volume = 0.35): void {
  try {
    unlockSounds();
    const a = reelCache.get(cooldownMs);
    if (!a) return;
    a.currentTime = 0;
    a.volume = Math.max(0, Math.min(1, volume));
    void a.play().catch(() => {
      // ignore
    });
  } catch {
    // ignore
  }
}

/** Stop any playing reel audio (error paths / early reset) */
export function stopReelSound(): void {
  try {
    for (const a of reelCache.values()) {
      if (!a.paused) {
        a.pause();
        a.currentTime = 0;
      }
    }
  } catch {
    // ignore
  }
}
