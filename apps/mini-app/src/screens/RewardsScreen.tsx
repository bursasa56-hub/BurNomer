import { useEffect, useState } from 'react';
import { DAILY_CYCLE, DAILY_REWARDS, formatMoney } from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { Confetti } from '../components/Confetti';
import { IconCheck } from '../components/Icons';
import { haptic } from '../telegram';

/** Countdown to a future timestamp — HH:MM:SS */
function countdownTo(targetMs: number, nowMs: number): string {
  const remain = Math.max(0, targetMs - nowMs);
  const hh = Math.floor(remain / 3_600_000);
  const mm = Math.floor((remain % 3_600_000) / 60_000);
  const ss = Math.floor((remain % 60_000) / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

export function RewardsScreen() {
  const { state, clockOffset, setError, refresh } = useStore();
  const [busy, setBusy] = useState(false);
  const [burst, setBurst] = useState(0);
  const [nowMs, setNowMs] = useState(Date.now());

  // 1s ticker for the countdown timer
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const claimedToday = state?.daily.claimedToday ?? false;
  const nextClaimAt = state?.daily.nextClaimAt ?? null;

  // Auto-refresh when the 24h timer runs out so the claim unlocks
  useEffect(() => {
    if (!claimedToday || nextClaimAt === null) return;
    const delay = Math.max(1000, nextClaimAt - (Date.now() + clockOffset)) + 1000;
    const t = setTimeout(() => void refresh(), delay);
    return () => clearTimeout(t);
  }, [claimedToday, nextClaimAt, clockOffset, refresh]);

  if (!state) return null;
  const daily = state.daily;
  // Countdown against the server clock — device clocks may be minutes off
  const timer = nextClaimAt !== null ? countdownTo(nextClaimAt, nowMs + clockOffset) : '00:00:00';

  // Reward for tomorrow: next day of the cycle after the claimed one
  const nextAfterClaim = daily.streak >= DAILY_CYCLE ? DAILY_REWARDS[0]! : DAILY_REWARDS[daily.streak]!;

  const claim = async () => {
    setBusy(true);
    try {
      await api.claimDaily();
      haptic('success');
      setBurst((n) => n + 1);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen">
      <Confetti burst={burst} />
      <div className="screen-title">НАГРАДЫ</div>
      <div className="screen-sub">
        Заходи каждый день и получай деньги. Пропустил день — календарь сбрасывается.
      </div>

      <div className="card daily-card">
        <div className="daily-grid">
          {DAILY_REWARDS.map((amount, i) => {
            const day = i + 1;
            const claimed = day <= daily.streak;
            const isToday = daily.day === day;
            return (
              <div key={day} className={`daily-tile ${claimed ? 'claimed' : ''} ${isToday ? 'today' : ''}`}>
                {claimed && (
                  <span className="daily-check">
                    <IconCheck size={12} />
                  </span>
                )}
                <span className="daily-day">ДЕНЬ {day}</span>
                <span className="daily-amount">+{formatMoney(amount)}</span>
              </div>
            );
          })}
        </div>

        {daily.claimedToday ? (
          <>
            <button className="btn btn-keep btn-daily-claim" disabled>
              УЖЕ ПОЛУЧЕНО · ЗАВТРА +{formatMoney(nextAfterClaim)}
            </button>
            <div className="daily-timer">
              Новая награда через <b>{timer}</b>
            </div>
          </>
        ) : (
          <button
            className={`btn btn-primary btn-daily-claim ${busy ? 'is-loading' : ''}`}
            disabled={busy}
            onClick={() => void claim()}
          >
            ЗАБРАТЬ {formatMoney(daily.reward ?? 0)}
          </button>
        )}
        <div className="daily-progress-hint">
          Собрано дней подряд: <b>{daily.streak}</b> из {DAILY_CYCLE}
        </div>
      </div>
    </div>
  );
}
