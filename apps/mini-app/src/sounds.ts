/** Game SFX via HTMLAudioElement with gesture priming.
 *  iOS WebView ignores preload until the element is actually played — so the
 *  first tap (haptic()) plays every element muted and pauses it right away:
 *  after that all plays start instantly with no decoding delay. */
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

/** Prime every sound from a user gesture: play muted + immediate pause.
 *  After this, plays start instantly (iOS keeps decoded audio in memory). */
export function unlockSounds(): void {
  if (unlocked) return;
  unlocked = true;
  for (const name of Object.keys(URLS) as SoundName[]) {
    try {
      const a = get(name);
      a.muted = true;
      void a
        .play()
        .then(() => {
          a.pause();
          a.currentTime = 0;
          a.muted = false;
        })
        .catch(() => {
          a.muted = false;
        });
    } catch {
      // ignore
    }
  }
}

/** Fire-and-forget SFX playback */
export function playSound(name: SoundName, volume = 1): void {
  try {
    unlockSounds();
    const a = get(name);
    a.muted = false;
    a.currentTime = 0;
    a.volume = Math.max(0, Math.min(1, volume));
    void a.play().catch(() => {
      // autoplay not yet unlocked — ignore
    });
  } catch {
    // ignore
  }
}

// --- Spinning reel: one file per cooldown length (2.5s..10s), lazy-loaded ---

const reelLoaders = import.meta.glob('./assets/sounds/reel-*.wav') as Record<
  string,
  () => Promise<{ default: string }>
>;

const reelCache = new Map<number, HTMLAudioElement>();

/** Load + prime the matching reel file early (call when stats load) */
export async function preloadReelSound(cooldownMs: number): Promise<void> {
  try {
    if (reelCache.has(cooldownMs)) return;
    const loader = reelLoaders[`./assets/sounds/reel-${cooldownMs}.wav`];
    if (!loader) return;
    const mod = await loader();
    const a = new Audio(mod.default);
    a.preload = 'auto';
    reelCache.set(cooldownMs, a);
    // prime it too — muted play/pause loads the data and unlocks the element
    a.muted = true;
    void a
      .play()
      .then(() => {
        a.pause();
        a.currentTime = 0;
        a.muted = false;
      })
      .catch(() => {
        a.muted = false;
      });
  } catch {
    // ignore
  }
}

/** Play the reel ticks for exactly this spin length */
export function playReelSound(cooldownMs: number, volume = 0.35): void {
  try {
    unlockSounds();
    const a = reelCache.get(cooldownMs);
    if (!a) return;
    a.muted = false;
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
