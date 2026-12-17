import { useCallback, useEffect, useRef, useState } from 'react';
import type { CaptchaChallenge } from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { haptic } from '../telegram';

/** Deterministic PRNG seeded by the challenge token — re-renders draw the
 *  exact same picture (polls must not shuffle the plate under the player) */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PLATE_W = 320;
const PLATE_H = 100;

/** Draws the challenge like classic web captchas: heavily rotated, stacked
 *  characters + strike-through waves and speckle noise, painted on a canvas
 *  so the answer text never lies in the DOM */
function CaptchaPlate({ challenge }: { challenge: CaptchaChallenge }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = PLATE_W * dpr;
    canvas.height = PLATE_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let seed = 2166136261;
    for (const ch of challenge.token) {
      seed ^= ch.charCodeAt(0);
      seed = Math.imul(seed, 16777619);
    }
    const rng = mulberry32(seed >>> 0);

    ctx.clearRect(0, 0, PLATE_W, PLATE_H);

    // stacked characters: strong tilt, shifting baseline, overlapping steps
    let x = 26 + rng() * 10;
    for (const ch of challenge.text) {
      const size = 36 + rng() * 16;
      ctx.save();
      ctx.font = `900 ${size}px "Courier New", monospace`;
      ctx.translate(x, PLATE_H / 2 + (rng() * 24 - 12));
      ctx.rotate(rng() * 1.1 - 0.55);
      ctx.fillStyle = rng() > 0.85 ? '#39415a' : '#12141c';
      const w = ctx.measureText(ch).width;
      ctx.fillText(ch, -w / 2, size / 3);
      x += w * (0.6 + rng() * 0.22); // overlaps the previous glyph
      ctx.restore();
    }

    // strike-through waves
    for (let i = 0; i < 3; i++) {
      const y0 = PLATE_H * (0.2 + rng() * 0.6);
      ctx.beginPath();
      ctx.moveTo(-6, y0);
      ctx.bezierCurveTo(
        PLATE_W * 0.3,
        y0 + (rng() * 34 - 17),
        PLATE_W * 0.65,
        y0 + (rng() * 34 - 17),
        PLATE_W + 6,
        y0 + (rng() * 22 - 11),
      );
      ctx.strokeStyle = `rgba(30, 34, 48, ${0.4 + rng() * 0.3})`;
      ctx.lineWidth = 1.5 + rng() * 2;
      ctx.stroke();
    }

    // speckle noise
    for (let i = 0; i < 70; i++) {
      ctx.fillStyle = `rgba(30, 34, 48, ${0.12 + rng() * 0.35})`;
      ctx.fillRect(rng() * PLATE_W, rng() * PLATE_H, 2 + rng() * 3, 1 + rng() * 2);
    }
  }, [challenge]);

  return <canvas ref={ref} className="captcha-plate-canvas" aria-hidden />;
}

/** Blocking anti-autoclicker gate: no close button, nothing behind is tappable
 *  until the text from the plate is typed correctly. A failed attempt swaps in
 *  a new combination within the same window */
export function CaptchaModal({ open, onSolved }: { open: boolean; onSolved(): void }) {
  const { markCaptchaSolved } = useStore();
  const [challenge, setChallenge] = useState<CaptchaChallenge | null>(null);
  const [issueFailed, setIssueFailed] = useState(false);
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const onSolvedRef = useRef(onSolved);
  onSolvedRef.current = onSolved;

  const loadChallenge = useCallback(() => {
    setIssueFailed(false);
    api
      .captchaIssue()
      .then((res) => {
        // the 100-spin counter filled up somewhere between the gate check and now
        if (!res.required || !res.token || !res.text) {
          onSolvedRef.current();
          return;
        }
        setChallenge({ token: res.token, text: res.text });
        setTimeout(() => inputRef.current?.focus(), 120);
      })
      .catch(() => {
        // no close by design — offer a retry instead
        setChallenge(null);
        setIssueFailed(true);
      });
  }, []);

  useEffect(() => {
    if (!open) {
      setChallenge(null);
      setAnswer('');
      setFailed(false);
      setBusy(false);
      setIssueFailed(false);
      return;
    }
    loadChallenge();
  }, [open, loadChallenge]);

  const check = useCallback(async () => {
    if (!challenge || busy) return;
    setBusy(true);
    try {
      const res = await api.captchaSolve(challenge.token, answer);
      if (res.ok) {
        haptic('success');
        markCaptchaSolved();
        onSolvedRef.current();
        return;
      }
      if (res.token && res.text) setChallenge({ token: res.token, text: res.text });
      setAnswer('');
      setFailed(true);
      haptic('error');
      setTimeout(() => setFailed(false), 1800);
    } catch {
      // network hiccup — keep the current challenge
    } finally {
      setBusy(false);
    }
  }, [challenge, busy, answer, markCaptchaSolved]);

  if (!open) return null;

  return (
    <div className="captcha-backdrop">
      <div className="captcha-card card">
        <div className="captcha-title">ПОДТВЕРДИ, ЧТО ТЫ ЧЕЛОВЕК</div>
        <p className="captcha-sub">
          Каждые 100 круток генератор просит подтвердить, что ты человек — так мы ловим автокликеры. Просто введи
          символы с таблички.
        </p>
        {issueFailed ? (
          <>
            <span className="captcha-error">Не удалось загрузить проверку</span>
            <button className="btn btn-keep" onClick={loadChallenge}>
              ПОВТОРИТЬ
            </button>
          </>
        ) : (
          <>
            {challenge ? (
              <div className="captcha-plate">
                <CaptchaPlate challenge={challenge} />
              </div>
            ) : (
              <div className="captcha-plate captcha-plate-loading">…</div>
            )}
            <input
              ref={inputRef}
              className="captcha-input"
              value={answer}
              maxLength={8}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              placeholder="СИМВОЛЫ"
              disabled={busy || !challenge}
              onChange={(e) => setAnswer(e.target.value.toUpperCase())}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void check();
                }
              }}
            />
            {failed && <span className="captcha-error">Не совпало — вот новая комбинация</span>}
            <button
              className={`btn btn-primary ${busy ? 'is-loading' : ''}`}
              disabled={busy || !challenge || answer.trim().length < 3}
              onClick={() => void check()}
            >
              ПРОВЕРИТЬ
            </button>
          </>
        )}
      </div>
    </div>
  );
}
