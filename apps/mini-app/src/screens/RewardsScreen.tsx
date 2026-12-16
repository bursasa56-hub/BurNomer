import { useCallback, useEffect, useState } from 'react';
import {
  DAILY_CYCLE,
  DAILY_REWARDS,
  SOCIAL_TASKS,
  formatMoney,
  type SocialTaskId,
  type SocialTaskState,
} from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { Confetti } from '../components/Confetti';
import { IconCheck } from '../components/Icons';
import { haptic, openTelegramLink } from '../telegram';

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

  // ---------- Subscription tasks ----------
  const [taskStates, setTaskStates] = useState<SocialTaskState[] | null>(null);
  const [tasksFailed, setTasksFailed] = useState(false);
  const [busyTasks, setBusyTasks] = useState(false);
  /** Tasks the auto-check found subscribed but unclaimed — the money waits for the manual press */
  const [readyIds, setReadyIds] = useState<SocialTaskId[]>([]);

  const loadTasks = useCallback(async () => {
    try {
      setTaskStates((await api.tasks()).tasks);
      setTasksFailed(false);
    } catch {
      setTaskStates(null);
      setTasksFailed(true);
    }
  }, []);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  /** Ask the server about the uncompleted tasks (one, or all of them when
   *  manualId is null). Auto-checks verify only; ONLY the manual press pays */
  const checkTasks = useCallback(
    async (manualId: SocialTaskId | null) => {
      const pending = SOCIAL_TASKS.filter(
        (t) => taskStates?.find((s) => s.id === t.id)?.completed === false && (manualId === null || t.id === manualId),
      );
      if (pending.length === 0) return;
      setBusyTasks(true);
      /** Something changed → reload, celebrate; `already` only refreshes the list */
      let changed = false;
      let refreshOnly = false;
      for (const task of pending) {
        const manual = task.id === manualId;
        try {
          const res = await api.checkTask(task.id, manual);
          if (res.reward) {
            changed = true;
            setReadyIds((prev) => prev.filter((id) => id !== task.id));
            setError(`Задание выполнено: +${formatMoney(res.reward)}`);
          } else if (res.completed) {
            refreshOnly = true; // done earlier — just refresh the list
            setReadyIds((prev) => prev.filter((id) => id !== task.id));
          } else if (res.subscribed) {
            // the auto-check found the subscription — no payout, a hint instead
            setReadyIds((prev) => (prev.includes(task.id) ? prev : [...prev, task.id]));
          } else if (manual) {
            setError('Подписка не найдена — подпишись и нажми «Проверить» ещё раз');
          }
        } catch (e) {
          if (manual) setError(e instanceof Error ? e.message : 'Не удалось проверить подписку');
        }
      }
      setBusyTasks(false);
      if (changed || refreshOnly) {
        if (changed) {
          haptic('success');
          setBurst((n) => n + 1);
        }
        await loadTasks();
        await refresh();
      }
    },
    [taskStates, setError, refresh, loadTasks],
  );

  // Back from Telegram after «Подписаться» → check silently
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void checkTasks(null);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [checkTasks]);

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

      <div className="card tasks-card">
        <div className="shop-section-title">ЗАДАНИЯ</div>
        {tasksFailed ? (
          <>
            <div className="empty-note">Задания сейчас недоступны</div>
            <button className="btn btn-keep" onClick={() => void loadTasks()}>
              ПОВТОРИТЬ
            </button>
          </>
        ) : (
          <>
            <div className="season-hint">Подпишись и нажми «Проверить» — награда придёт сразу</div>
            {SOCIAL_TASKS.map((task) => {
              const done = taskStates?.find((s) => s.id === task.id)?.completed;
              return (
                <div className={`task-row ${done ? 'done' : ''}`} key={task.id}>
                  <span className="task-icon">{task.id === 'sub_channel' ? '📣' : '💬'}</span>
                  <span className="task-text">
                    <b>{task.title}</b>
                    <span>{task.description}</span>
                  </span>
                  {done ? (
                    <span className="task-done">✅ +{formatMoney(task.reward)}</span>
                  ) : (
                    <span className="task-actions">
                  {readyIds.includes(task.id) ? (
                    <span className="task-ready">Ты подписан — жми «Проверить»</span>
                  ) : (
                    <button className="btn btn-keep btn-mini" onClick={() => openTelegramLink(task.url)}>
                      ПОДПИСАТЬСЯ
                    </button>
                  )}
                      <button
                        className="btn btn-primary btn-mini"
                        disabled={busyTasks || taskStates === null}
                        onClick={() => void checkTasks(task.id)}
                      >
                        ПРОВЕРИТЬ
                      </button>
                    </span>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}
