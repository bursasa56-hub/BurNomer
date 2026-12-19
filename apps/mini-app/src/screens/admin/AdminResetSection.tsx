import { useCallback, useState } from 'react';
import { formatMoney, type AdminPlayerPreview, type AdminResetResult } from '@burnomer/shared';
import { api } from '../../api';
import { useStore } from '../../state';
import { haptic } from '../../telegram';
import { AdminConfirmModal } from './AdminConfirmModal';
import { errorText } from './ui';

/** Main-mode account reset: username → preview → confirm */
export function AdminResetSection() {
  const { setError } = useStore();
  const [resetUsername, setResetUsername] = useState('');
  const [resetCandidate, setResetCandidate] = useState<AdminPlayerPreview | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetDone, setResetDone] = useState<AdminResetResult | null>(null);
  /** Four-step confirmation: 0 = closed, 1..4 = the confirmation shown */
  const [confirmResetAll, setConfirmResetAll] = useState(0);
  const [resetAllBusy, setResetAllBusy] = useState(false);
  const [resetAllDone, setResetAllDone] = useState<number | null>(null);

  const doResetAll = async () => {
    if (resetAllBusy) return;
    setResetAllBusy(true);
    try {
      const r = await api.adminResetAll();
      haptic('success');
      setResetAllDone(r.players);
      setConfirmResetAll(0);
      setResetCandidate(null);
      setResetDone(null);
    } catch (e) {
      setError(errorText(e, 'Ошибка сброса'));
    } finally {
      setResetAllBusy(false);
    }
  };

  const findResetPlayer = useCallback(async () => {
    const username = resetUsername.trim();
    if (!username || resetBusy) return;
    setResetBusy(true);
    setResetCandidate(null);
    setConfirmReset(false);
    setResetDone(null);
    try {
      const preview = await api.adminFindUser(username);
      haptic('light');
      setResetCandidate(preview);
    } catch (e) {
      setError(errorText(e, 'Игрок не найден'));
      setResetCandidate(null);
    } finally {
      setResetBusy(false);
    }
  }, [resetUsername, resetBusy, setError]);

  const doReset = async () => {
    if (!resetCandidate || resetBusy) return;
    setResetBusy(true);
    try {
      const result = await api.adminResetAccount(resetCandidate.username);
      haptic('success');
      setResetDone(result);
      setResetCandidate(null);
      setConfirmReset(false);
      setResetUsername('');
    } catch (e) {
      setError(errorText(e, 'Ошибка сброса'));
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <div className="admin-section">
      <div className="screen-title">СБРОС АККАУНТА</div>
      <div className="screen-sub">Обнуляет только основной режим — розыгрыш игрока не затрагивается</div>

      <div className="card admin-reset">
        <div className="detail-row">
          <span>Юзернейм</span>
          <input
            className="price-input price-input-modal"
            type="text"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={32}
            placeholder="@username"
            value={resetUsername}
            onChange={(e) => {
              setResetUsername(e.target.value.replace(/^@/, ''));
              setResetCandidate(null);
              setConfirmReset(false);
              setResetDone(null);
            }}
          />
        </div>
        <button
          className={`btn btn-keep ${resetBusy ? 'is-loading' : ''}`}
          disabled={resetBusy || resetUsername.trim().length < 3}
          onClick={() => void findResetPlayer()}
        >
          НАЙТИ ИГРОКА
        </button>

        {resetCandidate && (
          <div className="admin-reset-preview">
            <span>
              Игрок: <b>@{resetCandidate.username}</b> (ID {resetCandidate.id})
            </span>
            <span>
              Баланс: <b>{formatMoney(resetCandidate.balance)}</b>
            </span>
            <span>
              Номеров: <b>{resetCandidate.plates}</b> · круток: <b>{resetCandidate.spins}</b> · продано на:{' '}
              <b>{formatMoney(resetCandidate.totalSold)}</b>
            </span>
          </div>
        )}

        {resetCandidate && !confirmReset && (
          <button className="btn admin-reset-btn" onClick={() => setConfirmReset(true)}>
            СБРОСИТЬ ПРОГРЕСС
          </button>
        )}

        {resetDone && (
          <div className="admin-reset-preview">
            <span>
              ✅ Прогресс <b>@{resetDone.username}</b> обнулён
            </span>
            <span>
              Списано: <b>{formatMoney(resetDone.clearedBalance)}</b> · удалено номеров:{' '}
              <b>{resetDone.removedPlates}</b> · круток: <b>{resetDone.removedSpins}</b>
            </span>
          </div>
        )}
      </div>

      {confirmReset && resetCandidate && (
        <AdminConfirmModal
          title="ТОЧНО СБРОСИТЬ?"
          confirmLabel="ДА, ОБНУЛИТЬ"
          busy={resetBusy}
          onConfirm={() => void doReset()}
          onCancel={() => setConfirmReset(false)}
          lines={[
            <>
              Игрок: <b>@{resetCandidate.username}</b> (ID {resetCandidate.id})
            </>,
            <>
              Будет удалено: <b>{resetCandidate.plates}</b> номеров, <b>{resetCandidate.spins}</b> круток, вся
              прокачка, <b>{formatMoney(resetCandidate.balance)}</b> баланса, пасс (XP, премиум) и все задания
            </>,
            'Игрок начнёт с нуля. Отменить это нельзя.',
          ]}
        />
      )}

      <div className="card admin-reset" style={{ borderColor: 'rgba(248, 113, 113, 0.5)' }}>
        <div className="modal-head" style={{ color: '#f87171' }}>
          СБРОС ВСЕХ ИГРОКОВ
        </div>
        <div className="detail-row">
          <span style={{ fontSize: 11.5, opacity: 0.8 }}>
            Обнуляет прогресс ВСЕХ игроков: баланс, номера, крутки, прокачку, активации промокодов, задания и пасс.
            Розыгрыш не затрагивается. Коды промокодов останутся в списке.
          </span>
        </div>
        <button className="btn" disabled={resetAllBusy} onClick={() => setConfirmResetAll(1)}>
          СБРОСИТЬ ВСЕХ ИГРОКОВ
        </button>
        {resetAllDone !== null && (
          <div className="admin-reset-preview">
            <span>
              ✅ Прогресс <b>{resetAllDone}</b> игроков обнулён
            </span>
          </div>
        )}
      </div>

      {confirmResetAll === 1 && (
        <AdminConfirmModal
          title="СБРОС ВСЕХ ИГРОКОВ (1 ИЗ 4)"
          confirmLabel="ДАЛЕЕ"
          danger={true}
          busy={resetAllBusy}
          onConfirm={() => setConfirmResetAll(2)}
          onCancel={() => setConfirmResetAll(0)}
          lines={[
            'Будет удалено у ВСЕХ игроков: баланс, номера, крутки, прокачка,',
            'активации промокодов, задания, пасс (XP и премиум).',
            'Каждый начнёт с 50 000 ₽ с нуля.',
          ]}
        />
      )}

      {confirmResetAll === 2 && (
        <AdminConfirmModal
          title="ПОДТВЕРЖДЕНИЕ 2 ИЗ 4"
          confirmLabel="ДАЛЕЕ"
          danger={true}
          busy={resetAllBusy}
          onConfirm={() => setConfirmResetAll(3)}
          onCancel={() => setConfirmResetAll(0)}
          lines={[
            'Активный пасс и все черновики будут удалены полностью —',
            'раздел покажет «Следующий пасс скоро!».',
            'Коды промокодов останутся в списке, но все активации сгорят.',
          ]}
        />
      )}

      {confirmResetAll === 3 && (
        <AdminConfirmModal
          title="ПОДТВЕРЖДЕНИЕ 3 ИЗ 4"
          confirmLabel="ДАЛЕЕ"
          danger={true}
          busy={resetAllBusy}
          onConfirm={() => setConfirmResetAll(4)}
          onCancel={() => setConfirmResetAll(0)}
          lines={[
            'Прогресс всех игроков сгорит безвозвратно.',
            'Восстановление — только из бэкапа базы данных.',
            'Это последний шанс остановиться.',
          ]}
        />
      )}

      {confirmResetAll === 4 && (
        <AdminConfirmModal
          title="ПОДТВЕРЖДЕНИЕ 4 ИЗ 4"
          confirmLabel="ДА, ОБНУЛИТЬ ВСЕХ"
          danger={true}
          busy={resetAllBusy}
          onConfirm={() => void doResetAll()}
          onCancel={() => setConfirmResetAll(0)}
          lines={[
            'Точно обнулить ВСЕХ игроков?',
            'После обнуления отменить нельзя.',
          ]}
        />
      )}
    </div>
  );
}
