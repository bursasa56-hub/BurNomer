import { useCallback, useEffect, useState } from 'react';
import { formatMoney, type SeasonHistoryEntry } from '@burnomer/shared';
import { api } from '../../api';
import { useStore } from '../../state';
import { haptic } from '../../telegram';
import { useInnerBack } from '../../navigation';
import { PlayerProfileScreen } from '../PlayerProfileScreen';
import { AdminConfirmModal } from './AdminConfirmModal';
import { errorText, formatDay } from './ui';

const MEDALS = ['🥇', '🥈', '🥉'];

/** Finished raffles one per screen (◀ ▶ to flip through), winners open their
 *  profiles like in the player leaderboard; single / full history deletion */
export function SeasonHistorySection() {
  const { setError } = useStore();
  const [seasons, setSeasons] = useState<SeasonHistoryEntry[] | null>(null);
  const [index, setIndex] = useState(0);
  const [viewPlayerId, setViewPlayerId] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);

  // Telegram BackButton inside a player profile → back to the history
  useInnerBack(viewPlayerId !== null, () => setViewPlayerId(null));

  const reload = useCallback(async () => {
    try {
      setSeasons((await api.adminSeasonHistory()).seasons);
    } catch (e) {
      setError(errorText(e, 'Ошибка загрузки'));
      setSeasons([]);
    }
  }, [setError]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Newest first; the running raffle has no results yet and lives in its own section
  const finished = (seasons ?? []).filter((h) => h.status === 'finished');
  const idx = Math.min(index, Math.max(0, finished.length - 1));
  const current = finished[idx];

  const deleteCurrent = async () => {
    if (!current || busy) return;
    setBusy(true);
    try {
      const res = await api.adminSeasonDeleteHistory(current.id);
      haptic('success');
      setConfirmDelete(false);
      // stay in place: the next older raffle takes the deleted one's slot
      setError(`Розыгрыш №${current.id} удалён из истории (${res.removed})`);
      await reload();
    } catch (e) {
      setError(errorText(e, 'Ошибка удаления'));
    } finally {
      setBusy(false);
    }
  };

  const clearAll = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.adminSeasonClearHistory();
      haptic('success');
      setConfirmClear(false);
      setIndex(0);
      setError(`История очищена — удалено розыгрышей: ${res.removed}`);
      await reload();
    } catch (e) {
      setError(errorText(e, 'Ошибка удаления'));
    } finally {
      setBusy(false);
    }
  };

  if (viewPlayerId !== null) {
    return <PlayerProfileScreen playerId={viewPlayerId} backLabel="В историю" onBack={() => setViewPlayerId(null)} />;
  }

  return (
    <div className="admin-section">
      <div className="screen-title">ИСТОРИЯ РОЗЫГРЫШЕЙ</div>

      {seasons === null ? (
        <div className="empty-note">Загрузка…</div>
      ) : !current ? (
        <div className="empty-note">История пуста — завершённые розыгрыши появятся здесь</div>
      ) : (
        <>
          <div className="admin-history-nav">
            <button
              className="btn btn-mini"
              disabled={idx >= finished.length - 1}
              onClick={() => setIndex(idx + 1)}
              aria-label="Более старый розыгрыш"
            >
              ◀
            </button>
            <div className="admin-history-title">
              <b>РОЗЫГРЫШ №{current.id}</b>
              <span>
                {formatDay(current.startsAt)} — {current.finishedAt ? formatDay(current.finishedAt) : '—'} · участников:{' '}
                {current.participants}
              </span>
            </div>
            <button
              className="btn btn-mini"
              disabled={idx === 0}
              onClick={() => setIndex(idx - 1)}
              aria-label="Более новый розыгрыш"
            >
              ▶
            </button>
          </div>
          <div className="admin-history-counter">
            {idx + 1} из {finished.length}
          </div>

          {current.top.length === 0 ? (
            <div className="empty-note">Нет данных о топе</div>
          ) : (
            <div className="leaderboard">
              {current.top.map((w) => (
                <div
                  key={w.place}
                  className={`lb-row lb-clickable ${w.place <= 3 ? `lb-top lb-${w.place}` : ''}`}
                  onClick={() => setViewPlayerId(w.userId)}
                >
                  <span className="lb-rank">{w.place <= 3 ? MEDALS[w.place - 1] : w.place}</span>
                  <img
                    className="lb-avatar"
                    src={`/api/avatar/${w.userId}`}
                    alt=""
                    onError={(ev) => {
                      ev.currentTarget.style.display = 'none';
                    }}
                  />
                  <span className="lb-name">{w.username}</span>
                  {w.giftName && (
                    <span className="lb-prize">
                      🎁 {w.giftName}
                      {w.giftSentAt ? ' ✅' : ' ⚠️'}
                    </span>
                  )}
                  <span className="lb-value">{formatMoney(w.balance)}</span>
                </div>
              ))}
            </div>
          )}

          <div className="admin-actions-row">
            <button className="btn admin-reset-btn" onClick={() => setConfirmDelete(true)}>
              УДАЛИТЬ РОЗЫГРЫШ №{current.id}
            </button>
            {finished.length > 1 && (
              <button className="btn admin-reset-btn" onClick={() => setConfirmClear(true)}>
                ОЧИСТИТЬ ВСЮ ИСТОРИЮ
              </button>
            )}
          </div>
        </>
      )}

      {confirmDelete && current && (
        <AdminConfirmModal
          title="УДАЛИТЬ РОЗЫГРЫШ?"
          confirmLabel="УДАЛИТЬ"
          busy={busy}
          onConfirm={() => void deleteCurrent()}
          onCancel={() => setConfirmDelete(false)}
          lines={[
            <>Розыгрыш <b>№{current.id}</b></>,
            <>
              Участников: <b>{current.participants}</b> · записей в топе: <b>{current.top.length}</b>
            </>,
            'Будут удалены результаты топа, номера, крутки и прокачка участников этого розыгрыша. Записи о выданных NFT сохранятся.',
          ]}
        />
      )}

      {confirmClear && (
        <AdminConfirmModal
          title="ОЧИСТИТЬ ВСЮ ИСТОРИЮ?"
          confirmLabel="ОЧИСТИТЬ"
          busy={busy}
          onConfirm={() => void clearAll()}
          onCancel={() => setConfirmClear(false)}
          lines={[
            <>Завершённых розыгрышей: <b>{finished.length}</b></>,
            'Вся история будет удалена навсегда вместе с данными участников. Активный розыгрыш не затронется.',
          ]}
        />
      )}
    </div>
  );
}
