// Generates silence.wav — a 0.5 s near-silent clip used on iOS to open the
// audio session from a user gesture (see src/sounds.ts). Separate from
// gen-sounds.mjs on purpose: that one uses Math.random, so re-running it
// would rewrite every WAV in the repo.
// Run: node tools/gen-silence.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SR = 8000;
// 0.5 s → ~8 KB: deliberately above Vite's 4 KB assetsInlineLimit, so the
// production build ships it as a real file instead of a data: URL (iOS is
// picky about data-URL audio)
const DUR = 0.5;
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'assets', 'sounds');

const n = Math.round(DUR * SR);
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
// deterministic near-silence (±1 LSB): a real signal, inaudible
for (let i = 0; i < n; i++) {
  const fade = Math.min(1, i / 80, (n - i) / 80);
  const sample = Math.sin((2 * Math.PI * 440 * i) / SR) * (1 / 32767) * fade;
  buf.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'silence.wav'), buf);
console.log('silence.wav', DUR + 's', buf.length, 'bytes');
