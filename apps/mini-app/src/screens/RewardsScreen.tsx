import { useState } from 'react';
import { DAILY_CYCLE, DAILY_REWARDS, formatMoney } from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { Confetti } from '../components/Confetti';
import { IconCheck } from '../components/Icons';
import { haptic } from '../telegram';

export function RewardsScreen() {
  const { state, setError, refresh } = useStore();
  const [busy, setBusy] = useState(false);
  const [burst, setBurst] = useState(0);
  if (!state) return null;
  const daily = state.daily;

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

  // Reward for tomorrow: next day of the cycle after the claimed one
  const nextAfterClaim = daily.streak >= DAILY_CYCLE ? DAILY_REWARDS[0]! : DAILY_REWARDS[daily.streak]!;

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
          <button className="btn btn-keep btn-daily-claim" disabled>
            УЖЕ ПОЛУЧЕНО · ЗАВТРА +{formatMoney(nextAfterClaim)}
          </button>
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
