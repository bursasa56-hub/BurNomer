import { useEffect, useState } from 'react';
import { formatMoney } from '@burnomer/shared';
import { api } from '../api';
import { haptic } from '../telegram';

interface ReferralData {
  link: string | null;
  invited: number;
  qualified: number;
  buffMilestonesPaid: number;
  nextMilestone: { done: number; target: number };
  moneyReward: number;
  playtimeSeconds: number;
  milestone: number;
}

const BUFF_NAMES = ['Зелье удачи ×5', 'Скорость на 10 минут', '×2 деньги на 10 минут'];

/** Referral program: share a link, a friend who plays 5+ minutes pays 50 000;
 *  every 3rd qualified friend drops a random buff into the inventory */
export function ReferralScreen() {
  const [data, setData] = useState<ReferralData | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api
      .referral()
      .then(setData)
      .catch(() => setFailed(true));
  }, []);

  const copy = async () => {
    if (!data?.link) return;
    try {
      await navigator.clipboard.writeText(data.link);
    } catch {
      // Clipboard API is restricted in some WebViews — fallback for older iOS
      const input = document.querySelector<HTMLInputElement>('.ref-link-value');
      input?.select();
      document.execCommand('copy');
    }
    haptic('success');
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="screen ref-screen">
      <div className="screen-title">РЕФЕРАЛЬНАЯ СИСТЕМА</div>
      <div className="screen-sub">Приглашай друзей и получай награды</div>

      {failed && <div className="empty-note">Не удалось загрузить. Попробуй позже.</div>}

      {data && (
        <>
          <div className="card">
            <div className="shop-section-title">ТВОЯ ССЫЛКА</div>
            {data.link ? (
              <>
                <div className="ref-link-box">
                  <input className="ref-link-value" readOnly value={data.link} onClick={(e) => e.currentTarget.select()} />
                </div>
                <button className={`btn btn-primary btn-daily-claim ${copied ? 'is-done' : ''}`} onClick={() => void copy()}>
                  {copied ? 'СКОПИРОВАНО ✓' : 'СКОПИРОВАТЬ ССЫЛКУ'}
                </button>
              </>
            ) : (
              <div className="empty-note">Ссылка пока недоступна</div>
            )}
          </div>

          <div className="card">
            <div className="shop-section-title">КАК ЭТО РАБОТАЕТ</div>
            <div className="ref-step">
              <span className="ref-step-num">1</span>
              <span>Отправь ссылку другу — он нажмёт «Старт» в боте и пройдёт короткую проверку</span>
            </div>
            <div className="ref-step">
              <span className="ref-step-num">2</span>
              <span>
                Друг поиграет <b>{Math.round(data.playtimeSeconds / 60)} минут</b> → тебе{' '}
                <b>{formatMoney(data.moneyReward)}</b> на баланс
              </span>
            </div>
            <div className="ref-step">
              <span className="ref-step-num">3</span>
              <span>
                За каждые <b>{data.milestone}</b> таких друзей — случайный бафф в инвентарь (
                {BUFF_NAMES.map((n) => `«${n}»`).join(', ')})
              </span>
            </div>
            <div className="season-hint">Один аккаунт = одно приглашение. Друг должен быть новым игроком.</div>
          </div>

          <div className="card">
            <div className="shop-section-title">ТВОИ ДРУЗЬЯ</div>
            <div className="detail-rows">
              <div className="detail-row">
                <span>Приглашено</span>
                <b>{data.invited}</b>
              </div>
              <div className="detail-row">
                <span>Выполнили 5 минут</span>
                <b>{data.qualified}</b>
              </div>
              <div className="detail-row">
                <span>Баффов получено</span>
                <b>{data.buffMilestonesPaid}</b>
              </div>
            </div>
            <div className="ref-progress">
              <div className="ref-progress-label">
                До следующего баффа: <b>{data.nextMilestone.done}/{data.nextMilestone.target}</b>
              </div>
              <div className="capacity-bar">
                <div
                  className="capacity-fill"
                  style={{ width: `${Math.min(100, (data.nextMilestone.done / data.nextMilestone.target) * 100)}%` }}
                />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
