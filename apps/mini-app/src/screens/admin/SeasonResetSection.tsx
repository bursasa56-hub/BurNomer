import { useState } from 'react';
import { formatMoney, type SeasonAdminPlayerPreview } from '@burnomer/shared';
import { api } from '../../api';
import { useStore } from '../../state';
import { haptic } from '../../telegram';
import { AdminConfirmModal } from './AdminConfirmModal';
import { errorText } from './ui';

/** Season-account reset by username: find → preview → confirm */
export function SeasonResetSection() {
  const { setError } = useStore();
  const [resetUsername, setResetUsername] = useState('');
  const [resetCandidate, setResetCandidate] = useState<SeasonAdminPlayerPreview | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetDone, setResetDone] = useState<SeasonAdminPlayerPreview | null>(null);

  const findResetPlayer = async () => {
    if (resetBusy) return;
    setResetBusy(true);
    try {
      setResetCandidate(await api.adminSeasonFindUser(resetUsername.trim()));
      setConfirmReset(false);
      setResetDone(null);
    } catch (e) {
      setError(errorText(e, 'Игрок не найден'));
      setResetCandidate(null);
    } finally {
      setResetBusy(false);
    }
  };

  const doReset = async () => {
    if (!resetCandidate || resetBusy) return;
    setResetBusy(true);
    try {
      await api.adminSeasonResetUser(resetCandidate.userId);
      haptic('success');
      setResetDone(resetCandidate);
      setResetCandidate(null);
      setConfirmReset(false);
    } catch (e) {
      setError(errorText(e, 'Ошибка сброса'));
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <div className="admin-section">
      <div className="screen-title">СБРОС В РОЗЫГРЫШЕ</div>
      <div className="screen-sub">Обнуляется только режим розыгрыша — основной аккаунт не изменится</div>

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
              Игрок: <b>@{resetCandidate.username}</b>
            </span>
            <span>
              {resetCandidate.participates
                ? <>Баланс в розыгрыше: <b>{formatMoney(resetCandidate.seasonBalance)}</b></>
                : 'В текущем розыгрыше не участвует'}
            </span>
            <span>
              Номеров: <b>{resetCandidate.seasonPlates}</b> · круток: <b>{resetCandidate.seasonSpins}</b>
            </span>
          </div>
        )}

        {resetCandidate && !confirmReset && (
          <button className="btn admin-reset-btn" onClick={() => setConfirmReset(true)}>
            ОБНУЛИТЬ АККАУНТ В РОЗЫГРЫШЕ
          </button>
        )}

        {resetDone && (
          <div className="admin-reset-preview">
            <span>
              ✅ Аккаунт в розыгрыше <b>@{resetDone.username}</b> обнулён
            </span>
          </div>
        )}
      </div>

      {resetCandidate && confirmReset && (
        <AdminConfirmModal
          title="ТОЧНО ОБНУЛИТЬ?"
          confirmLabel="ДА, ОБНУЛИТЬ"
          busy={resetBusy}
          onConfirm={() => void doReset()}
          onCancel={() => setConfirmReset(false)}
          lines={[
            <>
              Аккаунт <b>@{resetCandidate.username}</b> в розыгрыше будет обнулён.
            </>,
            'Основной аккаунт останется нетронутым.',
          ]}
        />
      )}
    </div>
  );
}
