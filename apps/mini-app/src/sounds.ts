/** Game SFX. Primary path: Web Audio (decoded buffers start instantly).
 *  The AudioContext is created INSIDE a user gesture (haptic() → unlockSounds()
 *  on every tap) — required by iOS. Raw files are prefetched over plain fetch
 *  on app start, so decoding happens within ~100 ms of the first tap.
 *  Fallback path: HTMLAudioElement (works everywhere, slightly slower).
 *
 *  iOS is the exception: Web Audio obeys the silent switch (Telegram mutes it
 *  there), while HTML <audio> elements make Telegram switch the audio session
 *  to «playback», which ignores the switch. So on iOS the plain elements ARE
 *  the primary path. Caveat: iOS ignores element volume — every SFX plays at
 *  the level baked into its WAV. */
import clickUrl from './assets/sounds/click.wav';
import spinStartUrl from './assets/sounds/spin-start.wav';
import revealUrl from './assets/sounds/reveal.wav';
import rareUrl from './assets/sounds/rare.wav';
import legendaryUrl from './assets/sounds/legendary.wav';
import sellUrl from './assets/sounds/sell.wav';
import buyUrl from './assets/sounds/buy.wav';
import errorUrl from './assets/sounds/error.wav';
import silenceUrl from './assets/sounds/silence.wav';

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

const NAMES = Object.keys(URLS) as SoundName[];

/** iOS, including iPadOS that reports itself as a Mac */
const IS_IOS =
  typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

// --- Sound on / off (device-level setting, default on) ---

const SOUND_KEY = 'burnomer_sound';

function readSoundEnabled(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
}

let soundEnabled = readSoundEnabled();

export function isSoundEnabled(): boolean {
  return soundEnabled;
}

function setSoundEnabled(enabled: boolean): void {
  soundEnabled = enabled;
  try {
    localStorage.setItem(SOUND_KEY, enabled ? 'on' : 'off');
  } catch {
    // private mode etc. — the setting just won't persist
  }
  if (!enabled) stopReelSound();
}

/** Flips the setting; resolves to the new state */
export function toggleSound(): boolean {
  setSoundEnabled(!soundEnabled);
  return soundEnabled;
}

// --- HTMLAudio fallback ---
const audio = new Map<SoundName, HTMLAudioElement>();

function getHtmlAudio(name: SoundName): HTMLAudioElement {
  let a = audio.get(name);
  if (!a) {
    a = new Audio(URLS[name]);
    a.preload = 'auto';
    audio.set(name, a);
  }
  return a;
}

// --- Web Audio primary ---
let ctx: AudioContext | null = null;
const buffers = new Map<SoundName, AudioBuffer>();
const rawBuffers = new Map<SoundName, ArrayBuffer>();
const reelRaw = new Map<number, ArrayBuffer>();
const reelBuffers = new Map<number, AudioBuffer>();
let unlocked = false;
let prefetchStarted = false;
let playingReel: AudioBufferSourceNode | null = null;

function getCtx(): AudioContext {
  if (!ctx) {
    const AC: typeof AudioContext =
      window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC();
  }
  return ctx;
}

/** Plain network prefetch — no gesture required. Call once on app start. */
export function prefetchSounds(): void {
  if (prefetchStarted) return;
  prefetchStarted = true;
  // iOS plays through the elements themselves — they must exist and load early
  if (IS_IOS) for (const name of NAMES) getHtmlAudio(name);
  for (const name of NAMES) {
    void fetch(URLS[name])
      .then((r) => r.arrayBuffer())
      .then((b) => rawBuffers.set(name, b))
      .catch(() => {});
  }
}

let iosUnlocked = false;

/** Must be called from a user gesture (haptic() does this on every tap):
 *  creates the AudioContext, resumes it and decodes everything prefetched. */
export function unlockSounds(): void {
  try {
    if (IS_IOS) {
      // One gesture with real media playback switches Telegram's audio
      // session to «playback» — the silent switch stops muting the game
      if (!iosUnlocked) {
        iosUnlocked = true;
        const s = new Audio(silenceUrl);
        void s
          .play()
          .then(() => s.pause())
          .catch(() => {
            iosUnlocked = false;
          });
      }
      return;
    }
    const c = getCtx();
    if (c.state === 'suspended') void c.resume();
    for (const name of NAMES) {
      if (buffers.has(name)) continue;
      const raw = rawBuffers.get(name);
      if (raw) {
        void c
          .decodeAudioData(raw.slice(0))
          .then((b) => buffers.set(name, b))
          .catch(() => {});
      }
    }
    for (const [ms, raw] of reelRaw) {
      if (reelBuffers.has(ms)) continue;
      void c
        .decodeAudioData(raw.slice(0))
        .then((b) => reelBuffers.set(ms, b))
        .catch(() => {});
    }
    unlocked = true;
  } catch {
    // ignore
  }
}

function playViaWebAudio(name: SoundName, volume: number): boolean {
  const buf = buffers.get(name);
  if (!buf || !ctx || ctx.state !== 'running') return false;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = Math.max(0, Math.min(1, volume));
  src.connect(g).connect(ctx.destination);
  src.start();
  return true;
}

function playViaHtmlAudio(name: SoundName, volume: number): void {
  const a = getHtmlAudio(name);
  a.muted = false;
  a.currentTime = 0;
  a.volume = Math.max(0, Math.min(1, volume));
  void a.play().catch(() => {});
}

/** Fire-and-forget SFX playback: instant via Web Audio when ready,
 *  HTMLAudio fallback otherwise (and the only path on iOS) */
export function playSound(name: SoundName, volume = 1): void {
  if (!soundEnabled) return;
  try {
    unlockSounds();
    if (IS_IOS) {
      playViaHtmlAudio(name, volume);
      return;
    }
    if (playViaWebAudio(name, volume)) return;
    playViaHtmlAudio(name, volume);
  } catch {
    // ignore
  }
}

// --- Spinning reel: one file per cooldown length (2.5s..10s), lazy-loaded ---

const reelLoaders = import.meta.glob('./assets/sounds/reel-*.wav') as Record<
  string,
  () => Promise<{ default: string }>
>;

/** Every reel file length, ascending (2500..10000) */
const REEL_DURATIONS = Object.keys(reelLoaders)
  .map((key) => Number(/reel-(\d+)\.wav$/.exec(key)?.[1]))
  .filter((ms): ms is number => Number.isFinite(ms))
  .sort((a, b) => a - b);

const reelHtmlAudio = new Map<number, HTMLAudioElement>();

/** Start the reel ticks for the REMAINING part of a running spin (sound was
 *  toggled on mid-spin). Prefers the already-decoded buffer of the spin's own
 *  reel file → the ticks come instantly; any overshoot is cut by
 *  stopReelSound() at the reveal */
export function resumeReelSound(remainingMs: number, preferredMs: number, volume = 0.35): void {
  if (!soundEnabled || remainingMs <= 0) return;
  if (reelBuffers.has(preferredMs)) {
    playReelSound(preferredMs, volume);
    return;
  }
  const ready = REEL_DURATIONS.filter((ms) => reelBuffers.has(ms));
  const target = ready.filter((ms) => ms <= remainingMs).at(-1) ?? ready[0] ?? preferredMs;
  playReelSound(target, volume);
}

/** The reel element for this cooldown length (created and preloaded on first use) */
function getReelAudio(cooldownMs: number): Promise<HTMLAudioElement | null> {
  const existing = reelHtmlAudio.get(cooldownMs);
  if (existing) return Promise.resolve(existing);
  const loader = reelLoaders[`./assets/sounds/reel-${cooldownMs}.wav`];
  if (!loader) return Promise.resolve(null);
  return loader().then((mod) => {
    let a = reelHtmlAudio.get(cooldownMs);
    if (!a) {
      a = new Audio(mod.default);
      a.preload = 'auto';
      reelHtmlAudio.set(cooldownMs, a);
    }
    return a;
  });
}

/** Fetch the matching reel file early (plain fetch, no gesture needed) */
export async function preloadReelSound(cooldownMs: number): Promise<void> {
  try {
    if (IS_IOS) {
      await getReelAudio(cooldownMs);
      return;
    }
    if (reelRaw.has(cooldownMs)) return;
    const loader = reelLoaders[`./assets/sounds/reel-${cooldownMs}.wav`];
    if (!loader) return;
    const mod = await loader();
    const raw = await (await fetch(mod.default)).arrayBuffer();
    reelRaw.set(cooldownMs, raw);
    unlockSounds(); // if the context is already running, decode right away
  } catch {
    // ignore
  }
}

function playReelViaWebAudio(cooldownMs: number, volume: number): boolean {
  const buf = reelBuffers.get(cooldownMs);
  if (!buf || !ctx || ctx.state !== 'running') return false;
  stopReelSound();
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = Math.max(0, Math.min(1, volume));
  src.connect(g).connect(ctx.destination);
  src.onended = () => {
    if (playingReel === src) playingReel = null;
  };
  src.start();
  playingReel = src;
  return true;
}

async function playReelViaHtmlAudio(cooldownMs: number, volume: number): Promise<void> {
  const a = await getReelAudio(cooldownMs);
  if (!a) return;
  a.muted = false;
  a.currentTime = 0;
  a.volume = Math.max(0, Math.min(1, volume));
  void a.play().catch(() => {});
}

/** Play the reel ticks for exactly this spin length */
export function playReelSound(cooldownMs: number, volume = 0.35): void {
  if (!soundEnabled) return;
  try {
    unlockSounds();
    if (IS_IOS) {
      void playReelViaHtmlAudio(cooldownMs, volume);
      return;
    }
    if (playReelViaWebAudio(cooldownMs, volume)) return;
    void playReelViaHtmlAudio(cooldownMs, volume);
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
  try {
    for (const a of reelHtmlAudio.values()) {
      if (!a.paused) {
        a.pause();
        a.currentTime = 0;
      }
    }
  } catch {
    // ignore
  }
}
