import { useCallback, useEffect, useState } from 'react';
import type { SeasonSuspiciousAccount } from '@burnomer/shared';
import { api } from '../../api';
import { useStore } from '../../state';
import { haptic } from '../../telegram';
import { useInnerBack } from '../../navigation';
import { PlayerProfileScreen } from '../PlayerProfileScreen';
import { AdminConfirmModal } from './AdminConfirmModal';
import { errorText } from './ui';

/** Anti-clicker flags of the running raffle: open the profile, reset the
 *  season account (with confirmation) or dismiss the flag */
export function SeasonSuspiciousSection() {
  const { setError } = useStore();
  const [suspicious, setSuspicious] = useState<SeasonSuspiciousAccount[] | null>(null);
  const [viewPlayerId, setViewPlayerId] = useState<number | null>(null);
  /** Account waiting for the reset confirmation */
  const [resetCandidate, setResetCandidate] = useState<SeasonSuspiciousAccount | null>(null);
  const [resetBusy, setResetBusy] = useState(false);

  // Telegram BackButton inside a player profile → back to the list
  useInnerBack(viewPlayerId !== null, () => setViewPlayerId(null));

  const reload = useCallback(async () => {
    try {
      setSuspicious((await api.adminSeasonSuspicious()).accounts);
    } catch (e) {
      setError(errorText(e, 'Ошибка загрузки'));
      setSuspicious([]);
    }
  }, [setError]);

  useEffect(() => {
    void reload();
  }, [reload]);

  /** Run an action, then refresh; resolves to whether it succeeded */
  const act = async (fn: () => Promise<unknown>): Promise<boolean> => {
    try {
      await fn();
      await reload();
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };

  if (viewPlayerId !== null) {
    return <PlayerProfileScreen playerId={viewPlayerId} backLabel="К подозрительным" onBack={() => setViewPlayerId(null)} />;
  }

  return (
    <div className="admin-section">
      <div className="screen-title">ПОДОЗРИТЕЛЬНЫЕ</div>
      <div className="screen-sub">Аккаунты с нечеловеческими сериями круток в розыгрыше</div>

      {suspicious === null ? (
        <div className="empty-note">Загрузка…</div>
      ) : suspicious.length === 0 ? (
        <div className="empty-note">Подозрений нет</div>
      ) : (
        <div className="card">
          {suspicious.map((a) => (
            <div className="season-gift-row" key={a.flagId}>
              <button className="admin-player-link" onClick={() => setViewPlayerId(a.userId)}>
                {a.username ? `@${a.username}` : `Игрок ${a.userId}`}
              </button>
              <span>{a.reason}</span>
              <span className="gift-meta">
                {a.live ? '🟢 в сети сейчас' : '⚪ не в сети'}
                {a.runMinutes !== null && ` · сессия: ${a.runMinutes} мин`}
                {a.runSpins > 1 && ` · круток подряд: ${a.runSpins}`}
              </span>
              <div className="gift-actions">
                <button className="btn gift-btn" onClick={() => setViewPlayerId(a.userId)}>
                  Профиль
                </button>
                <button className="btn gift-btn" onClick={() => setResetCandidate(a)}>
                  Обнулить в розыгрыше
                </button>
                <button className="btn gift-btn" onClick={() => void act(() => api.adminSeasonDismissFlag(a.flagId))}>
                  Отклонить
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {resetCandidate && (
        <AdminConfirmModal
          title="ОБНУЛИТЬ АККАУНТ В РОЗЫГРЫШЕ?"
          confirmLabel="ДА, ОБНУЛИТЬ"
          busy={resetBusy}
          onConfirm={() => {
            setResetBusy(true);
            void act(() => api.adminSeasonResetUser(resetCandidate.userId)).then((ok) => {
              setResetBusy(false);
              if (!ok) return;
              haptic('success');
              setResetCandidate(null);
            });
          }}
          onCancel={() => setResetCandidate(null)}
          lines={[
            <>
              Игрок: <b>{resetCandidate.username ? `@${resetCandidate.username}` : `Игрок ${resetCandidate.userId}`}</b>
            </>,
            <>Причина: <b>{resetCandidate.reason}</b></>,
            <>Круток подряд: <b>{resetCandidate.runSpins}</b>
            </>,
            'Аккаунт в режиме розыгрыша будет обнулён. Основной аккаунт не изменится.',
          ]}
        />
      )}
    </div>
  );
}
