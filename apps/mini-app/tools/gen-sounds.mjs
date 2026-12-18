// Sound generator: synthesizes all game SFX as small mono 22 kHz WAVs.
// Run: node tools/gen-sounds.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SR = 22050;
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'assets', 'sounds');
fs.mkdirSync(OUT, { recursive: true });

function writeWav(name, samples) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, samples[i] || 0));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  fs.writeFileSync(path.join(OUT, name), buf);
  console.log(name, (n / SR).toFixed(2) + 's', Math.round(buf.length / 1024) + 'KB');
}

const silence = (dur) => new Float32Array(Math.round(dur * SR));

// exponential-ish decay envelope
const env = (t, dur, curve = 5) => Math.exp(-curve * (t / dur));
// linear ramp 0..1
const ramp = (t, dur) => Math.max(0, Math.min(1, t / dur));

function mix(...tracks) {
  const len = Math.max(...tracks.map((t) => t.length));
  const out = new Float32Array(len);
  for (const tr of tracks) for (let i = 0; i < tr.length; i++) out[i] += tr[i];
  return out;
}

function gain(track, g) {
  return track.map((v) => v * g);
}

// Bell tone: fundamental + inharmonic partials, exponential decay
function bell(freq, dur, vol = 1, startAt = 0) {
  const n = Math.round(dur * SR);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const e = env(t, dur, 6);
    out[i] =
      vol *
      e *
      (Math.sin(2 * Math.PI * freq * t) * 0.6 +
        Math.sin(2 * Math.PI * freq * 2.7 * t) * 0.25 * Math.exp(-9 * (t / dur)) +
        Math.sin(2 * Math.PI * freq * 5.4 * t) * 0.12 * Math.exp(-14 * (t / dur)));
  }
  // pad with `offset` SAMPLES of silence (silence() takes seconds, not samples!)
  const offset = Math.round(startAt * SR);
  const full = new Float32Array(offset);
  return mix(full, out);
}

// Pitch sweep sine
function sweep(f0, f1, dur, vol = 1, curve = 1) {
  const n = Math.round(dur * SR);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const p = t / dur;
    const f = f0 + (f1 - f0) * Math.pow(p, curve);
    phase += (2 * Math.PI * f) / SR;
    out[i] = vol * Math.sin(phase) * Math.min(1, ramp(t, 0.01)) * env(t, dur, 2.5);
  }
  return out;
}

// White noise with amplitude envelope
function noiseBurst(dur, vol = 1, curve = 6) {
  const n = Math.round(dur * SR);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    out[i] = vol * (Math.random() * 2 - 1) * env(t, dur, curve);
  }
  return out;
}

// Simple saw buzz
function buzz(freq, dur, vol = 1) {
  const n = Math.round(dur * SR);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    phase += freq / SR;
    const saw = 2 * (phase - Math.floor(phase + 0.5));
    out[i] = vol * saw * env(t, dur, 4);
  }
  return out;
}

// --- 1. UI click: short dry tick ---
{
  const s = mix(sweep(1900, 1300, 0.05, 0.7, 1), noiseBurst(0.02, 0.35, 30));
  writeWav('click.wav', gain(s, 0.7));
}

// --- 2. Spin start: rising whoosh ---
{
  const s = mix(sweep(240, 900, 0.5, 0.75, 1.4), gain(noiseBurst(0.5, 0.16, 2.2), 1));
  writeWav('spin-start.wav', gain(s, 0.85));
}

// --- 3. Reveal: quick pop when a plate stops ---
{
  const s = mix(sweep(720, 190, 0.14, 0.85, 0.8), noiseBurst(0.015, 0.3, 40));
  writeWav('reveal.wav', gain(s, 0.75));
}

// --- 4. Rare (epic): rising major arpeggio C5 E5 G5 ---
{
  const s = mix(
    bell(523.25, 0.3, 0.5, 0),
    bell(659.25, 0.3, 0.5, 0.09),
    bell(783.99, 0.42, 0.6, 0.18),
  );
  writeWav('rare.wav', gain(s, 0.9));
}

// --- 5. Legendary: big fanfare C5 E5 G5 C6 + sparkle ---
{
  const sparkle = mix(
    bell(2093, 0.3, 0.16, 0.3),
    bell(2637, 0.3, 0.14, 0.42),
    bell(3136, 0.28, 0.12, 0.54),
  );
  const s = mix(
    bell(523.25, 0.35, 0.55, 0),
    bell(659.25, 0.35, 0.55, 0.11),
    bell(783.99, 0.4, 0.6, 0.22),
    bell(1046.5, 0.6, 0.7, 0.33),
    sparkle,
  );
  writeWav('legendary.wav', gain(s, 0.95));
}

// --- 6. Sell: descending coin trickle (money leaves your hand) ---
{
  const pitches = [2093, 1760, 1568, 1319];
  const starts = [0, 0.08, 0.17, 0.27];
  const s = mix(
    sweep(900, 350, 0.45, 0.25, 1.2),
    ...pitches.map((f, i) => bell(f, 0.2, 0.32, starts[i])),
  );
  writeWav('sell.wav', gain(s, 0.85));
}

// --- 7. Buy: cash-register thunk + two confident ascending pings ---
{
  const thunk = silence(0.0);
  const low = mix(buzz(110, 0.12, 0.5), sweep(180, 90, 0.14, 0.4, 1));
  const s = mix(
    low,
    bell(1046.5, 0.25, 0.4, 0.12),
    bell(1568, 0.3, 0.5, 0.22),
  );
  writeWav('buy.wav', gain(mix(thunk, s), 0.9));
}

// --- 8. Error: dull buzz ---
{
  writeWav('error.wav', gain(buzz(140, 0.28, 0.5), 0.8));
}

// --- 9. Reel loops: rapid mechanical slot ticks, one file PER COOLDOWN
// length (2.5 s .. 10 s, step 750 ms) so the sound lasts exactly as long
// as the spin. Lower sample rate keeps 11 files small. ---
{
  const SR_REEL = 11025;
  const cooldowns = [1000]; // 1 s — быстрый бафф скорости
  for (let ms = 10000; ms >= 2500; ms -= 750) cooldowns.push(ms);
  const tickEvery = 0.055; // seconds between ticks (same density as before)

  for (const ms of cooldowns) {
    const dur = ms / 1000;
    const n = Math.round(dur * SR_REEL);
    const out = new Float32Array(n);
    const tickSamples = Math.round(0.045 * SR_REEL);
    for (let t = 0; t + tickSamples < n; t += Math.round(tickEvery * SR_REEL)) {
      const idx = Math.round(t / Math.round(tickEvery * SR_REEL));
      const wobble = 1 + ((idx % 3) - 1) * 0.06;
      // small tick: noise attack + descending blip
      for (let j = 0; j < tickSamples; j++) {
        const tt = j / SR_REEL;
        const e = Math.exp(-30 * tt);
        const noise = (Math.random() * 2 - 1) * 0.5 * Math.exp(-120 * tt);
        const f = 950 * wobble + (700 * wobble - 950 * wobble) * Math.pow(j / tickSamples, 0.6);
        let phase = 0;
        void phase;
        const blip = Math.sin(2 * Math.PI * f * tt) * 0.6 * e;
        out[t + j] += (noise + blip) * 0.9;
      }
    }
    const buf = Buffer.alloc(44 + n * 2);
    buf.write('RIFF', 0);
    buf.writeUInt32LE(36 + n * 2, 4);
    buf.write('WAVE', 8);
    buf.write('fmt ', 12);
    buf.writeUInt32LE(16, 16);
    buf.writeUInt16LE(1, 20);
    buf.writeUInt16LE(1, 22);
    buf.writeUInt32LE(SR_REEL, 24);
    buf.writeUInt32LE(SR_REEL * 2, 28);
    buf.writeUInt16LE(2, 32);
    buf.writeUInt16LE(16, 34);
    buf.write('data', 36);
    buf.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, out[i] || 0)) * 32767), 44 + i * 2);
    const file = `reel-${ms}.wav`;
    fs.writeFileSync(path.join(OUT, file), buf);
    console.log(file, dur.toFixed(2) + 's', Math.round(buf.length / 1024) + 'KB');
  }
}


// Щелчок колеса: тот самый из первой версии звука крутки (шум + блип 1400 Гц)
function wheelTick() {
  const dur = 0.05;
  const n = Math.round(dur * SR);
  const out = new Float32Array(n);
  for (let j = 0; j < n; j++) {
    const e = Math.exp(-j / (0.0025 * SR));
    out[j] += (Math.random() * 2 - 1) * 0.5 * e + Math.sin((j / SR) * 1400) * 0.3 * e;
  }
  return out;
}
writeWav('wheel-tick.wav', gain(wheelTick(), 0.8));

console.log('all sounds generated to', OUT);

// Колесо фортуны: трещотка, замедляющаяся к остановке (ease-out), ~4.6 s
function wheelSpin() {
  const dur = 12.5;
  const n = Math.round(dur * SR);
  const out = new Float32Array(n);
  let t = 0;
  let gap = 1 / 26;
  while (t < 11.4) {
    const i = Math.round(t * SR);
    const clickLen = Math.round(0.008 * SR);
    for (let j = 0; j < clickLen; j++) {
      const k = i + j;
      if (k >= n) break;
      const e = Math.exp(-j / (0.0025 * SR));
      out[k] += (Math.random() * 2 - 1) * 0.5 * e + Math.sin((j / SR) * 1400) * 0.3 * e;
    }
    gap *= 1.03;
    t += gap;
  }
  const land = Math.round(11.7 * SR);
  const landLen = Math.round(0.14 * SR);
  for (let j = 0; j < landLen; j++) {
    const k = land + j;
    if (k >= n) break;
    const e = Math.exp(-j / (0.035 * SR));
    out[k] += Math.sin((j / SR) * 220) * 0.6 * e;
  }
  return out;
}
writeWav('wheel-spin.wav', wheelSpin());
