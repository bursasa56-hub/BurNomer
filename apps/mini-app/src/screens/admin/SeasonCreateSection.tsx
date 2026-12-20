import { useState } from 'react';
import { api } from '../../api';
import { useStore } from '../../state';
import { haptic } from '../../telegram';
import { AdminConfirmModal } from './AdminConfirmModal';
import { useSeasonAdmin } from './useSeasonAdmin';
import { prizeNames } from './SeasonCurrentSection';
import type { AdminSection } from './AdminScreen';

const DURATIONS = [
  { days: 3, label: '3 дня' },
  { days: 7, label: '7 дней' },
  { days: 14, label: '14 дней' },
];

/** Prepare the next raffle: duration + prizes for the top-3 (picked from the
 *  admin's own Telegram NFT gifts) + launch. Prizes are locked once a raffle
 *  is running. Prizes are handed out manually after the finish */
export function SeasonCreateSection({ setSection }: { setSection(s: AdminSection): void }) {
  const { admin, act } = useSeasonAdmin();
  const { refresh } = useStore();
  const [duration, setDuration] = useState(7);
  const [confirmStart, setConfirmStart] = useState(false);
  const [startBusy, setStartBusy] = useState(false);
  /** Local mirror of the prize picks: two quick select changes must not
   *  revert each other while the server state is reloading. null = in sync */
  const [prizeOverride, setPrizeOverride] = useState<[number | null, number | null, number | null] | null>(null);

  if (!admin) return <div className="empty-note">Загрузка…</div>;

  const active = admin.season?.status === 'active';
  const prizes = prizeOverride ?? admin.prizes;

  const setPrize = (tier: number, value: number | null) => {
    const next = [...prizes] as [number | null, number | null, number | null];
    next[tier - 1] = value;
    setPrizeOverride(next);
    // a rejected pick snaps the selects back to the server state
    void act(() => api.adminSeasonSetPrizes(next[0], next[1], next[2])).then((ok) => {
      if (!ok) setPrizeOverride(null);
    });
  };

  const start = async () => {
    setStartBusy(true);
    const ok = await act(() => api.adminSeasonStart(duration));
    setStartBusy(false);
    setConfirmStart(false);
    if (ok) {
      haptic('success');
      // the mode switcher / admin badges follow the new season state
      await refresh();
      setSection('season-current');
    }
  };

  return (
    <div className="admin-section season-admin">
      <div className="screen-title">СОЗДАТЬ РОЗЫГРЫШ</div>
      <div className="screen-sub">Длительность, призы для топ-3 и запуск</div>

      <div className="card">
        <div className="shop-section-title">ДЛИТЕЛЬНОСТЬ</div>
        <div className="season-duration">
          {DURATIONS.map((d) => (
            <button
              key={d.days}
              className={`btn season-dur ${duration === d.days ? 'active' : ''}`}
              onClick={() => setDuration(d.days)}
            >
              {d.label}
            </button>
          ))}
        </div>
        <div className="season-hint">
          У всех участников будет одинаковый стартовый баланс и чистый лист: без рынка, ежедневных наград и промокодов
        </div>
      </div>

      <div className="card">
        <div className="shop-section-title">ПРИЗЫ ТОП-3 (ТВОИ NFT)</div>
        {active ? (
          <>
            {prizeNames(admin).map((name, i) => (
              <div className="detail-row" key={i}>
                <span>{['🥇', '🥈', '🥉'][i]} Т{i + 1}</span>
                <b>{name ? `🎁 ${name}` : 'приз не предусмотрен'}</b>
              </div>
            ))}
            <div className="season-hint">Розыгрыш идёт — призы зафиксированы до его конца.</div>
          </>
        ) : (
          <>
            {[1, 2, 3].map((tier) => {
              const selected = prizes[tier - 1];
              const options = admin.gifts.filter((g) => g.status === 'in_warehouse' || g.id === selected);
              return (
                <div className="season-prize-row" key={tier}>
                  <span>{['🥇', '🥈', '🥉'][tier - 1]} Т{tier}</span>
                  <select
                    value={selected ?? ''}
                    onChange={(e) => setPrize(tier, e.target.value === '' ? null : Number(e.target.value))}
                  >
                    <option value="">— без приза —</option>
                    {options.map((g) => (
                      <option value={g.id} key={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
            <div className="season-hint">
              Выбирай NFT из своего инвентаря Telegram. После итогов победителям придёт сообщение —
              ты выдаёшь призы вручную в течение часа. После запуска розыгрыша призы изменить нельзя.
            </div>
          </>
        )}
      </div>

      {active ? (
        <div className="card">
          <div className="season-hint">Розыгрыш уже идёт — сначала заверши его, чтобы запустить новый.</div>
          <button className="btn" onClick={() => setSection('season-current')}>
            К ТЕКУЩЕМУ РОЗЫГРЫШУ
          </button>
        </div>
      ) : (
        <button className="btn btn-primary" onClick={() => setConfirmStart(true)}>
          ЗАПУСТИТЬ РОЗЫГРЫШ
        </button>
      )}

      {confirmStart && (
        <AdminConfirmModal
          title="ЗАПУСК РОЗЫГРЫША"
          confirmLabel="ЗАПУСТИТЬ"
          danger={false}
          busy={startBusy}
          onConfirm={() => void start()}
          onCancel={() => setConfirmStart(false)}
          lines={[
            <>Длительность: <b>{duration} дн.</b></>,
            'Всем игрокам придёт объявление. Участники начнут с чистого листа.',
          ]}
        />
      )}
    </div>
  );
}
