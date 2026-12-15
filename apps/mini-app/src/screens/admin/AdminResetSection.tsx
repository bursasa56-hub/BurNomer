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
              прокачка и <b>{formatMoney(resetCandidate.balance)}</b> баланса
            </>,
            'Игрок начнёт с нуля. Отменить это нельзя.',
          ]}
        />
      )}
    </div>
  );
}
