import { formatMoney, type SeasonGameState } from '@burnomer/shared';
import { useStore } from '../state';

const MEDALS = ['🥇', '🥈', '🥉'];

/** One-time explanation of the raffle mode, shown on the player's first visit
 *  (flag: users.season_intro_seen). Reuses the tutorial card styling */
export function SeasonIntroModal({ open, onClose }: { open: boolean; onClose(): void }) {
  const { state } = useStore();
  if (!open) return null;

  const season = (state as SeasonGameState | null)?.season ?? null;
  const prizes = season?.prizes ?? [];
  const daysLeft = season ? Math.max(0, Math.ceil((season.endsAt - Date.now()) / 86_400_000)) : 0;
  const dayLabel = daysLeft % 10 === 1 && daysLeft % 100 !== 11 ? 'день' : [2, 3, 4].includes(daysLeft % 10) ? 'дня' : 'дней';

  return (
    <div className="tutorial-backdrop">
      <div className="tutorial-card card season-intro">
        <div className="tutorial-emoji">🏆</div>
        <div className="tutorial-title">Что такое «Розыгрыш»</div>
        <p className="tutorial-text">
          Отдельный режим на время розыгрыша. У каждого участника свой баланс —{' '}
          <b>{formatMoney(season?.startBalance ?? 0)}</b> на старте. Без рынка, ежедневных наград и промокодов: только
          крутки и продажи.
        </p>
        <p className="tutorial-text">Кто наберёт самый большой баланс к итогам — забирает приз:</p>
        <div className="season-intro-prizes">
          {prizes.map((p) => (
            <div key={p.tier}>
              {MEDALS[p.tier - 1]} {p.giftName ? `NFT «${p.giftName}»` : 'приз будет назначен'}
            </div>
          ))}
        </div>
        {season && (
          <p className="tutorial-text">
            ⏳ До итогов: <b>{daysLeft}</b> {dayLabel}
          </p>
        )}
        <p className="tutorial-extra">⛔ Автокликеры запрещены — аккаунт будет обнулён</p>
        <button className="btn btn-primary" onClick={onClose}>
          ПОНЯТНО
        </button>
      </div>
    </div>
  );
}
