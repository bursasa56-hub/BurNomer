import { useCallback, useEffect, useRef, useState } from 'react';
import type { CaptchaChallenge } from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { haptic } from '../telegram';

/** Deterministic per-character tilt of the plate letters — visual noise only */
function tiltFor(text: string, i: number): number {
  const code = text.charCodeAt(i) || 65;
  return ((i * 7 + code) % 11) - 5;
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
        // the hour passed somewhere between the gate check and now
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
          Раз в час генератор просит подтвердить проверку — так мы ловим автокликеры. Просто введи символы с таблички.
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
              <div className="captcha-plate" aria-hidden>
                {challenge.text.split('').map((ch, i) => (
                  <span key={`${challenge.token}-${i}`} style={{ transform: `rotate(${tiltFor(challenge.text, i)}deg)` }}>
                    {ch}
                  </span>
                ))}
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
