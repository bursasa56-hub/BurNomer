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
import wheelSpinUrl from './assets/sounds/wheel-spin.wav';
import wheelTickUrl from './assets/sounds/wheel-tick.wav';
import silenceUrl from './assets/sounds/silence.wav';

export type SoundName = 'click' | 'spinStart' | 'reveal' | 'rare' | 'legendary' | 'sell' | 'buy' | 'error' | 'wheelSpin' | 'wheelTick';

const URLS: Record<SoundName, string> = {
  click: clickUrl,
  spinStart: spinStartUrl,
  reveal: revealUrl,
  rare: rareUrl,
  legendary: legendaryUrl,
  sell: sellUrl,
  buy: buyUrl,
  error: errorUrl,
  wheelSpin: wheelSpinUrl,
  wheelTick: wheelTickUrl,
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
  // A running reel never restarts: with sound off it keeps playing silently,
  // toggling on just unmutes it from the current position
  if (enabled) {
    unlockSounds(); // inside the same gesture → the context is ready for SFX
    unmuteReelSound();
  } else {
    muteReelSound();
  }
}

function muteReelSound(): void {
  try {
    if (playingReelGain) playingReelGain.gain.value = 0;
  } catch {
    // ignore
  }
  try {
    if (playingReelHtml) playingReelHtml.muted = true;
  } catch {
    // ignore
  }
}

function unmuteReelSound(): void {
  try {
    if (playingReelGain) playingReelGain.gain.value = REEL_VOLUME;
  } catch {
    // ignore
  }
  try {
    if (playingReelHtml) playingReelHtml.muted = false;
  } catch {
    // ignore
  }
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
let playingReelGain: GainNode | null = null;
let playingReelHtml: HTMLAudioElement | null = null;

/** Standard reel loudness — a mid-spin unmute restores exactly it */
const REEL_VOLUME = 0.35;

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
      .then((b) => {
        rawBuffers.set(name, b);
        // длинная трещотка колеса декодируется сразу при старте приложения —
        // она должна начинаться мгновенно, без задержки на decodeAudioData
        if (name === 'wheelSpin') {
          try {
            const c = getCtx();
            void c.decodeAudioData(b.slice(0)).then((buf) => buffers.set(name, buf)).catch(() => {});
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {});
  }
  // HTML-элемент колеса тоже прогреваем заранее (fallback-путь и iOS)
  getHtmlAudio('wheelSpin');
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

const reelHtmlAudio = new Map<number, HTMLAudioElement>();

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

function playReelViaWebAudio(cooldownMs: number): boolean {
  const buf = reelBuffers.get(cooldownMs);
  if (!buf || !ctx || ctx.state !== 'running') return false;
  stopReelSound();
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  // a spin started with sound off still runs the ticks silently — unmuting
  // mid-spin continues them with volume instead of restarting
  g.gain.value = soundEnabled ? REEL_VOLUME : 0;
  src.connect(g).connect(ctx.destination);
  src.onended = () => {
    if (playingReel === src) {
      playingReel = null;
      playingReelGain = null;
    }
  };
  src.start();
  playingReel = src;
  playingReelGain = g;
  return true;
}

async function playReelViaHtmlAudio(cooldownMs: number): Promise<void> {
  const a = await getReelAudio(cooldownMs);
  if (!a) return;
  a.muted = !soundEnabled; // silent playback still runs through
  a.currentTime = 0;
  if (!IS_IOS) a.volume = REEL_VOLUME;
  void a
    .play()
    .then(() => {
      playingReelHtml = a;
    })
    .catch(() => {});
}

/** Play the reel ticks for exactly this spin length. ALWAYS plays: with the
 *  sound off it runs muted, and a mid-spin toggle just unmutes it — the tick
 *  sequence never restarts mid-spin */
export function playReelSound(cooldownMs: number): void {
  try {
    unlockSounds();
    if (IS_IOS) {
      void playReelViaHtmlAudio(cooldownMs);
      return;
    }
    if (playReelViaWebAudio(cooldownMs)) return;
    void playReelViaHtmlAudio(cooldownMs);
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
  playingReelGain = null;
  try {
    if (playingReelHtml) {
      playingReelHtml.pause();
      playingReelHtml.currentTime = 0;
      playingReelHtml.muted = false;
      playingReelHtml = null;
    }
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

// --- Колесо фортуны: длинная трещотка с немедленным стартом и остановкой ---

let playingWheelSrc: AudioBufferSourceNode | null = null;
let playingWheelHtml: HTMLAudioElement | null = null;
let wheelHtmlAudio: HTMLAudioElement | null = null;

function getWheelHtmlAudio(): HTMLAudioElement {
  if (!wheelHtmlAudio) {
    wheelHtmlAudio = new Audio(wheelSpinUrl);
    wheelHtmlAudio.preload = 'auto';
  }
  return wheelHtmlAudio;
}

/** Старт трещотки колеса. Вызывается СРАЗУ при нажатии кнопки (до запроса
 *  API и счёта) — задержки между нажатием и звуком нет */
export function playWheelSpinSound(volume = 0.5): void {
  if (!soundEnabled) return;
  try {
    unlockSounds();
    if (IS_IOS) {
      const a = getWheelHtmlAudio();
      a.muted = false;
      a.currentTime = 0;
      void a.play().then(() => {
        playingWheelHtml = a;
      }).catch(() => {});
      return;
    }
    const buf = buffers.get('wheelSpin');
    if (buf && ctx && ctx.state === 'running') {
      stopWheelSpinSound();
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = Math.max(0, Math.min(1, volume));
      src.connect(g).connect(ctx.destination);
      src.start();
      playingWheelSrc = src;
      return;
    }
    const a = getWheelHtmlAudio();
    a.muted = false;
    a.currentTime = 0;
    void a.play().then(() => {
      playingWheelHtml = a;
    }).catch(() => {});
  } catch {
    // ignore
  }
}

/** Остановить трещотку (отмена счёта, приз выпал, ошибка) */
export function stopWheelSpinSound(): void {
  try {
    playingWheelSrc?.stop();
  } catch {
    // ignore
  }
  playingWheelSrc = null;
  try {
    if (playingWheelHtml) {
      playingWheelHtml.pause();
      playingWheelHtml.currentTime = 0;
      playingWheelHtml = null;
    }
  } catch {
    // ignore
  }
}
