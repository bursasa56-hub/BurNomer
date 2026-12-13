/** Game SFX: tiny synthesized WAVs played via HTMLAudioElement.
 *  Sounds unlock on the first user gesture (iOS requires it) — the central
 *  tap-feedback point haptic() calls unlockSounds(). */
import clickUrl from './assets/sounds/click.wav';
import spinStartUrl from './assets/sounds/spin-start.wav';
import reelUrl from './assets/sounds/reel.wav';
import revealUrl from './assets/sounds/reveal.wav';
import rareUrl from './assets/sounds/rare.wav';
import legendaryUrl from './assets/sounds/legendary.wav';
import sellUrl from './assets/sounds/sell.wav';
import buyUrl from './assets/sounds/buy.wav';
import errorUrl from './assets/sounds/error.wav';

export type SoundName =
  | 'click'
  | 'spinStart'
  | 'reelStart'
  | 'reveal'
  | 'rare'
  | 'legendary'
  | 'sell'
  | 'buy'
  | 'error';

/** Single volume for every money-in moment (sell / income / daily reward) */
export const MONEY_IN_VOLUME = 0.85;
/** Single volume for every money-out moment (buy / upgrade / activate) */
export const MONEY_OUT_VOLUME = 0.85;

const URLS: Record<SoundName, string> = {
  click: clickUrl,
  spinStart: spinStartUrl,
  reelStart: reelUrl,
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
      const a = get(name);
      a.load();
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

/** The spinning-reel loop — a separate element with loop=true.
 *  Started inside the spin tap gesture (iOS-friendly), stopped on reveal. */
let reelAudio: HTMLAudioElement | null = null;

export function startReelSound(volume = 0.35): void {
  try {
    unlockSounds();
    if (!reelAudio) {
      reelAudio = new Audio(reelUrl);
      reelAudio.loop = true;
    }
    reelAudio.currentTime = 0;
    reelAudio.volume = Math.max(0, Math.min(1, volume));
    void reelAudio.play().catch(() => {
      // autoplay not yet unlocked — ignore
    });
  } catch {
    // ignore
  }
}

export function stopReelSound(): void {
  try {
    if (reelAudio) {
      reelAudio.pause();
      reelAudio.currentTime = 0;
    }
  } catch {
    // ignore
  }
}
