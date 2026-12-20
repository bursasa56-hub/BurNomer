import { useState } from 'react';
import type { SeasonAdminState } from '@burnomer/shared';
import { api } from '../../api';
import { useStore } from '../../state';
import { haptic } from '../../telegram';
import { AdminConfirmModal } from './AdminConfirmModal';
import { useSeasonAdmin } from './useSeasonAdmin';
import { formatMsk } from './ui';
import type { AdminSection } from './AdminScreen';

/** Prize names of the season: index 0..2 = tiers 1..3, null = no prize */
export function prizeNames(admin: SeasonAdminState): [string | null, string | null, string | null] {
  const name = (tier: number): string | null => {
    const id = admin.prizes[tier - 1];
    if (id === null) return null;
    return admin.gifts.find((g) => g.id === id)?.name ?? null;
  };
  return [name(1), name(2), name(3)];
}

export function SeasonCurrentSection({ setSection }: { setSection(s: AdminSection): void }) {
  const { admin, act } = useSeasonAdmin();
  const { refresh } = useStore();
  /** 0 = idle, 1 = first confirmation shown, 2 = final confirmation shown */
  const [finishStep, setFinishStep] = useState(0);
  const [finishBusy, setFinishBusy] = useState(false);

  if (!admin) return <div className="empty-note">Загрузка…</div>;

  const s = admin.season;
  const active = s?.status === 'active';
  const prizes = prizeNames(admin);

  const finish = async () => {
    setFinishBusy(true);
    const ok = await act(() => api.adminSeasonFinish());
    setFinishBusy(false);
    setFinishStep(0);
    if (ok) {
      haptic('success');
      // the mode switcher / admin badges follow the finished season
      await refresh();
    }
  };

  return (
    <div className="admin-section season-admin">
      <div className="screen-title">ТЕКУЩИЙ РОЗЫГРЫШ</div>

      {active && s ? (
        <div className="card">
          <div className="shop-section-title">{s.name.toUpperCase()} · ИДЁТ</div>
          <div className="detail-rows">
            <div className="detail-row">
              <span>Участников</span>
              <b>{admin.participants}</b>
            </div>
            <div className="detail-row">
              <span>Длительность</span>
              <b>{s.durationDays} дн.</b>
            </div>
            <div className="detail-row">
              <span>Старт</span>
              <b>{formatMsk(s.startsAt)}</b>
            </div>
          <div className="detail-row">
            <span>Итоги</span>
            <b>{formatMsk(s.endsAt)}</b>
          </div>
        </div>
        <button className="btn admin-reset-btn" onClick={() => setFinishStep(1)}>
          ЗАВЕРШИТЬ СЕЙЧАС
        </button>
        </div>
      ) : (
        <div className="card">
          <div className="empty-note">Розыгрыш не активен</div>
          <button className="btn btn-primary" onClick={() => setSection('season-create')}>
            СОЗДАТЬ РОЗЫГРЫШ
          </button>
        </div>
      )}

      <div className="card">
        <div className="shop-section-title">{active ? 'ПРИЗЫ ТОП-3' : 'ПРИЗЫ СЛЕДУЮЩЕГО РОЗЫГРЫША'}</div>
        {prizes.map((name, i) => (
          <div className="detail-row" key={i}>
            <span>{['🥇', '🥈', '🥉'][i]} Т{i + 1}</span>
            <b>{name ? `🎁 ${name}` : 'приз не предусмотрен'}</b>
          </div>
        ))}
        {active ? (
          <div className="season-hint">Розыгрыш идёт — призы зафиксированы до его конца.</div>
        ) : (
          <button className="btn" onClick={() => setSection('season-create')}>
            ВЫБРАТЬ ПРИЗЫ
          </button>
        )}
      </div>

      {finishStep === 1 && s && (
        <AdminConfirmModal
          title="ЗАВЕРШИТЬ СЕЙЧАС?"
          confirmLabel="ПРОДОЛЖИТЬ"
          onConfirm={() => setFinishStep(2)}
          onCancel={() => setFinishStep(0)}
          lines={[`Розыгрыш «${s.name}» завершится досрочно. Победителям и всем игрокам придёт сообщение: призы ты выдаёшь вручную в течение часа.`]}
        />
      )}

      {finishStep === 2 && s && (
        <AdminConfirmModal
          title="ФИНАЛЬНОЕ ПОДТВЕРЖДЕНИЕ"
          confirmLabel="ЗАВЕРШИТЬ РОЗЫГРЫШ"
          busy={finishBusy}
          onConfirm={() => void finish()}
          onCancel={() => setFinishStep(0)}
          lines={[
            <b>Действие необратимо.</b>,
            'Розыгрыш завершится, победителям придёт сообщение о выигрыше. Не забудь выдать призы в течение часа.',
          ]}
        />
      )}
    </div>
  );
}
