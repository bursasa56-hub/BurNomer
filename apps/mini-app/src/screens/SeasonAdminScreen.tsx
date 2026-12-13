import { useEffect, useState } from 'react';
import { formatMoney } from '@burnomer/shared';
import { api } from '../api';
import type { SeasonAdminState, SeasonGiftAddInput, SeasonHistoryEntry, SeasonSuspiciousAccount } from '@burnomer/shared';

export function SeasonAdminScreen() {
  const [admin, setAdmin] = useState<SeasonAdminState | null>(null);
  const [history, setHistory] = useState<SeasonHistoryEntry[]>([]);
  const [suspicious, setSuspicious] = useState<SeasonSuspiciousAccount[]>([]);
  const [duration, setDuration] = useState(7);
  const [confirm1, setConfirm1] = useState(false);
  const [confirm2, setConfirm2] = useState(false);
  const [giftForm, setGiftForm] = useState<SeasonGiftAddInput>({ giftId: '', name: '', details: '' });
  const [error, setError] = useState<string | null>(null);

  const reload = async () => {
    try {
      const [a, h, s] = await Promise.all([api.adminSeasonState(), api.adminSeasonHistory(), api.adminSeasonSuspicious()]);
      setAdmin(a);
      setHistory(h.seasons);
      setSuspicious(s.accounts);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка загрузки');
    }
  };
  useEffect(() => { void reload(); }, []);

  const act = async (fn: () => Promise<unknown>) => {
    try { await fn(); await reload(); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Ошибка'); }
  };

  if (!admin) return <div className="screen"><div className="screen-title">АДМИНКА СЕЗОНА</div><div className="empty-note">Загрузка…{error ? ` — ${error}` : ''}</div></div>;

  const s = admin.season;

  return (
    <div className="screen season-admin">
      <div className="screen-title">АДМИНКА СЕЗОНА</div>
      {error && <div className="toast">{error}</div>}

      {!s && (
        <div className="card">
          <div className="shop-section-title">ЗАПУСК СЕЗОНА</div>
          <div className="season-duration">
            {duration === 3 && <button className="btn season-dur active">3 дня</button>}
            {duration !== 3 && <button className="btn season-dur" onClick={() => setDuration(3)}>3 дня</button>}
            {duration === 7 && <button className="btn season-dur active">7 дней</button>}
            {duration !== 7 && <button className="btn season-dur" onClick={() => setDuration(7)}>7 дней</button>}
            {duration === 14 && <button className="btn season-dur active">14 дней</button>}
            {duration !== 14 && <button className="btn season-dur" onClick={() => setDuration(14)}>14 дней</button>}
          </div>
          <button className="btn admin-reset-btn" onClick={() => void act(() => api.adminSeasonStart(duration))}>
            ЗАПУСТИТЬ СЕЗОН
          </button>
        </div>
      )}

      {s && (
        <div className="card">
          <div className="shop-section-title">{s.name.toUpperCase()} · {s.status === 'active' ? 'ИДЁТ' : 'ЗАВЕРШЁН'}</div>
          <div>Участников: {admin.participants}</div>
          {s.status === 'active' && !confirm1 && (
            <button className="btn admin-reset-btn" onClick={() => setConfirm1(true)}>ЗАВЕРШИТЬ СЕЙЧАС</button>
          )}
          {s.status === 'active' && confirm1 && !confirm2 && (
            <div>
              <p>Точно завершить? Призы будут переданы топ-3 автоматически.</p>
              <button className="btn admin-reset-btn" onClick={() => setConfirm2(true)}>ПОДТВЕРДИТЬ</button>
              <button className="btn" onClick={() => setConfirm1(false)}>Отмена</button>
            </div>
          )}
          {s.status === 'active' && confirm1 && confirm2 && (
            <div>
              <p><b>Финальное подтверждение. Действие необратимо.</b></p>
              <button className="btn admin-reset-btn" onClick={() => { setConfirm1(false); setConfirm2(false); void act(() => api.adminSeasonFinish()); }}>ЗАВЕРШИТЬ СЕЗОН</button>
              <button className="btn" onClick={() => { setConfirm1(false); setConfirm2(false); }}>Отмена</button>
            </div>
          )}
        </div>
      )}

      <div className="card">
        <div className="shop-section-title">ПРИЗЫ Т1/Т2/Т3</div>
        {[1, 2, 3].map((tier) => {
          const selected = admin.prizes[tier - 1];
          const warehouse = admin.gifts.filter((g) => g.status === 'in_warehouse' || g.id === selected);
          return (
            <div className="season-prize-row" key={tier}>
              <span>Т{tier}</span>
              <select
                value={selected ?? ''}
                onChange={(e) => {
                  const v = e.target.value === '' ? null : Number(e.target.value);
                  const next = [...admin.prizes] as [number | null, number | null, number | null];
                  next[tier - 1] = v;
                  void act(() => api.adminSeasonSetPrizes(next[0], next[1], next[2]));
                }}
              >
                <option value="">— без приза —</option>
                {warehouse.map((g) => <option value={g.id} key={g.id}>{g.name}</option>)}
              </select>
            </div>
          );
        })}
        {!admin.season && <div className="empty-note">Назначать призы можно после запуска сезона</div>}
      </div>

      <div className="card">
        <div className="shop-section-title">СКЛАД ПОДАРКОВ ({admin.gifts.length})</div>
        {admin.gifts.map((g) => (
          <div className="season-gift-row" key={g.id}>
            <b>{g.name}</b>
            <span className="season-gift-status">{g.status}{g.tier ? ` · Т${g.tier}` : ''}{g.sentToUsername ? ` · @${g.sentToUsername}` : ''}</span>
            {g.status === 'failed' && <span className="season-gift-fail">{g.failReason}</span>}
            {g.status === 'failed' && <button className="btn" onClick={() => void act(() => api.adminSeasonRetryGift(g.id))}>Повторить</button>}
            {(g.status === 'failed' || g.status === 'assigned') && (
              <button className="btn" onClick={() => void act(() => api.adminSeasonMarkGiftSent(g.id))}>Выдан вручную</button>
            )}
            {g.status === 'in_warehouse' && <button className="btn" onClick={() => void act(() => api.adminSeasonDeleteGift(g.id))}>Удалить</button>}
          </div>
        ))}
        <div className="season-gift-add">
          <input className="promo-input" placeholder="gift_id" value={giftForm.giftId}
                 onChange={(e) => setGiftForm({ ...giftForm, giftId: e.target.value })} />
          <input className="promo-input" placeholder="Название" value={giftForm.name}
                 onChange={(e) => setGiftForm({ ...giftForm, name: e.target.value })} />
          <input className="promo-input" placeholder="Описание (модель/фон)" value={giftForm.details ?? ''}
                 onChange={(e) => setGiftForm({ ...giftForm, details: e.target.value })} />
          <button className="btn admin-reset-btn"
                  onClick={() => void act(async () => { await api.adminSeasonAddGift(giftForm); setGiftForm({ giftId: '', name: '', details: '' }); })}>
            ДОБАВИТЬ
          </button>
        </div>
      </div>

      <div className="card">
        <div className="shop-section-title">ПОДОЗРИТЕЛЬНЫЕ ({suspicious.length})</div>
        {suspicious.map((a) => (
          <div className="season-gift-row" key={a.flagId}>
            <b>{a.username ? `@${a.username}` : `Игрок ${a.userId}`}</b>
            <span>{a.reason}</span>
            <button className="btn admin-reset-btn" onClick={() => void act(() => api.adminSeasonResetUser(a.userId))}>Обнулить сезонный акк</button>
            <button className="btn" onClick={() => void act(() => api.adminSeasonDismissFlag(a.flagId))}>Отклонить</button>
          </div>
        ))}
        {suspicious.length === 0 && <div className="empty-note">Подозрений нет</div>}
      </div>

      <div className="card">
        <div className="shop-section-title">ИСТОРИЯ СЕЗОНОВ</div>
        {history.map((h) => (
          <div className="season-history-row" key={h.id}>
            <b>{h.name} · {h.status === 'active' ? 'идёт' : 'завершён'}</b>
            {h.top.map((w) => (
              <div key={w.place}>
                {['🥇', '🥈', '🥉'][w.place - 1]} {w.username} — {formatMoney(w.balance)}
                {w.giftName && ` · 🎁 ${w.giftName}${w.giftSentAt ? ' ✅' : ' ⚠️'}`}
              </div>
            ))}
          </div>
        ))}
        {history.length === 0 && <div className="empty-note">Пока пусто</div>}
      </div>
    </div>
  );
}
