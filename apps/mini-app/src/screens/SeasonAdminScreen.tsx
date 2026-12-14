import { useEffect, useState } from 'react';
import { formatMoney } from '@burnomer/shared';
import { api } from '../api';
import { openTelegramLink } from '../telegram';
import type {
  OwnerGiftInfo,
  SeasonAdminPlayerPreview,
  SeasonAdminState,
  SeasonGiftAddInput,
  SeasonGiftInfo,
  SeasonGiftStatus,
  SeasonHistoryEntry,
  SeasonSuspiciousAccount,
} from '@burnomer/shared';

const GIFT_STATUS_TEXT: Record<SeasonGiftStatus, string> = {
  in_warehouse: 'На складе',
  assigned: 'Назначен',
  sent: 'Выдан',
  failed: 'Ошибка',
};

export function SeasonAdminScreen() {
  const [admin, setAdmin] = useState<SeasonAdminState | null>(null);
  const [history, setHistory] = useState<SeasonHistoryEntry[]>([]);
  const [suspicious, setSuspicious] = useState<SeasonSuspiciousAccount[]>([]);
  const [duration, setDuration] = useState(7);
  const [confirm1, setConfirm1] = useState(false);
const [confirm2, setConfirm2] = useState(false);
const [startConfirm, setStartConfirm] = useState(false);
const [addOpen, setAddOpen] = useState(false);
  const [myGifts, setMyGifts] = useState<OwnerGiftInfo[] | null>(null);
  const [myGiftsLoading, setMyGiftsLoading] = useState(false);
  const [manualAdd, setManualAdd] = useState(false);
  const [giftForm, setGiftForm] = useState<SeasonGiftAddInput>({ giftId: '', name: '', details: '' });
  // season-account reset (mirrors the main admin reset, season-only scope)
  const [resetUsername, setResetUsername] = useState('');
  const [resetCandidate, setResetCandidate] = useState<SeasonAdminPlayerPreview | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetDone, setResetDone] = useState<SeasonAdminPlayerPreview | null>(null);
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

  const openDeposit = async () => {
    setAddOpen(true);
    setMyGifts(null);
    setManualAdd(false);
    setMyGiftsLoading(true);
    try {
      const res = await api.adminSeasonMyGifts();
      setMyGifts(res.gifts);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось получить твои NFT');
      setMyGifts([]);
    } finally {
      setMyGiftsLoading(false);
    }
  };

  const findResetPlayer = async () => {
    setResetBusy(true);
    try {
      setResetCandidate(await api.adminSeasonFindUser(resetUsername.trim()));
      setConfirmReset(false);
      setResetDone(null);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Игрок не найден');
      setResetCandidate(null);
    } finally {
      setResetBusy(false);
    }
  };

  if (!admin) return <div className="screen"><div className="screen-title">АДМИНКА РОЗЫГРЫША</div><div className="empty-note">Загрузка…{error ? ` — ${error}` : ''}</div></div>;

  const s = admin.season;
  const warehouseGifts = admin.gifts.filter((g) => g.status !== 'sent');

  return (
    <div className="screen season-admin">
      <div className="screen-title">АДМИНКА РОЗЫГРЫША</div>
      {error && <div className="toast">{error}</div>}

      {(!s || s.status === 'finished') && (
        <div className="card">
          <div className="shop-section-title">ЗАПУСК РОЗЫГРЫША</div>
          <div className="season-duration">
            {duration === 3 && <button className="btn season-dur active">3 дня</button>}
            {duration !== 3 && <button className="btn season-dur" onClick={() => setDuration(3)}>3 дня</button>}
            {duration === 7 && <button className="btn season-dur active">7 дней</button>}
            {duration !== 7 && <button className="btn season-dur" onClick={() => setDuration(7)}>7 дней</button>}
            {duration === 14 && <button className="btn season-dur active">14 дней</button>}
            {duration !== 14 && <button className="btn season-dur" onClick={() => setDuration(14)}>14 дней</button>}
          </div>
          <button className="btn admin-reset-btn" onClick={() => setStartConfirm(true)}>
            ЗАПУСТИТЬ РОЗЫГРЫШ
          </button>
        </div>
      )}

      {startConfirm && (
        <div className="modal-backdrop" onClick={() => setStartConfirm(false)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setStartConfirm(false)}>✕</button>
            <div className="modal-head">ЗАПУСК РОЗЫГРЫША</div>
            <p>Розыгрыш на <b>{duration} дней</b>. Всем игрокам придёт объявление, балансы у участников обнулятся.</p>
            <div className="card-actions">
              <button className="btn admin-reset-btn" onClick={() => { setStartConfirm(false); void act(() => api.adminSeasonStart(duration)); }}>
                ЗАПУСТИТЬ РОЗЫГРЫШ
              </button>
              <button className="btn" onClick={() => setStartConfirm(false)}>Отмена</button>
            </div>
          </div>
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
            <div className="season-actions">
              <p>Точно завершить? Призы будут переданы топ-3 автоматически.</p>
              <button className="btn admin-reset-btn" onClick={() => setConfirm2(true)}>ПОДТВЕРДИТЬ</button>
              <button className="btn" onClick={() => setConfirm1(false)}>Отмена</button>
            </div>
          )}
        </div>
      )}

      {s && s.status === 'active' && confirm1 && confirm2 && (
        <div className="modal-backdrop" onClick={() => { setConfirm2(false); setConfirm1(false); }}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => { setConfirm2(false); setConfirm1(false); }}>✕</button>
            <div className="modal-head">ФИНАЛЬНОЕ ПОДТВЕРЖДЕНИЕ</div>
            <p><b>Действие необратимо.</b> Розыгрыш завершится, призы уйдут топ-3 автоматически.</p>
            <div className="card-actions">
              <button className="btn admin-reset-btn" onClick={() => { setConfirm1(false); setConfirm2(false); void act(() => api.adminSeasonFinish()); }}>ЗАВЕРШИТЬ РОЗЫГРЫШ</button>
              <button className="btn" onClick={() => { setConfirm2(false); setConfirm1(false); }}>Отмена</button>
            </div>
          </div>
        </div>
      )}

      <div className="card">
        <div className="shop-section-title">ПРИЗЫ ТОП-3 (ИЗ СКЛАДА)</div>
        {[1, 2, 3].map((tier) => {
          const selected = admin.prizes[tier - 1];
          const options = admin.gifts.filter((g) => g.status === 'in_warehouse' || g.id === selected);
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
                {options.map((g) => <option value={g.id} key={g.id}>{g.name}</option>)}
              </select>
            </div>
          );
        })}
        <div className="season-hint">Выбери призы из склада — при запуске они закрепятся за розыгрышем</div>
      </div>

      <div className="card">
        <div className="shop-section-title">СКЛАД NFT ({warehouseGifts.length})</div>
        <div className="season-hint">Склад — это подарки, переданные боту. Обновляется автоматически</div>
        <button className="btn admin-reset-btn season-deposit-btn" onClick={() => void openDeposit()}>
          + ЗАКИНУТЬ NFT
        </button>
        {warehouseGifts.length === 0 ? (
          <div className="empty-note">Склад пуст — закинь первый подарок</div>
        ) : (
          <div className="inventory-grid">
            {warehouseGifts.map((g) => (
              <GiftCard key={g.id} gift={g} act={act} />
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <div className="modal-head">ОБНУЛИТЬ АККАУНТ В РОЗЫГРЫШЕ</div>
        <div className="season-hint">Обнулится только режим розыгрыша — основной аккаунт не изменится</div>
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

        {resetCandidate && !confirmReset && (
          <>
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
            <button className="btn admin-reset-btn" onClick={() => setConfirmReset(true)}>
              ОБНУЛИТЬ АККАУНТ В РОЗЫГРЫШЕ
            </button>
          </>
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
        <div className="modal-backdrop" onClick={() => setConfirmReset(false)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setConfirmReset(false)}>✕</button>
            <div className="modal-head">ТОЧНО ОБНУЛИТЬ?</div>
            <p><b>Аккаунт @{resetCandidate.username} в розыгрыше будет обнулён.</b> Основной аккаунт останется нетронутым.</p>
            <div className="card-actions">
              <button
                className={`btn admin-reset-btn ${resetBusy ? 'is-loading' : ''}`}
                disabled={resetBusy}
                onClick={() => {
                  setResetBusy(true);
                  void act(() => api.adminSeasonResetUser(resetCandidate.userId)).then(() => {
                    setResetDone(resetCandidate);
                    setResetCandidate(null);
                    setConfirmReset(false);
                  }).finally(() => setResetBusy(false));
                }}
              >
                ДА, ОБНУЛИТЬ
              </button>
              <button className="btn" onClick={() => setConfirmReset(false)}>Отмена</button>
            </div>
          </div>
        </div>
      )}

      <div className="card">
        <div className="shop-section-title">ПОДОЗРИТЕЛЬНЫЕ ({suspicious.length})</div>
        {suspicious.map((a) => (
          <div className="season-gift-row" key={a.flagId}>
            <b>{a.username ? `@${a.username}` : `Игрок ${a.userId}`}</b>
            <span>{a.reason}</span>
            <span className="gift-meta">
              {a.live ? '🟢 в сети сейчас' : '⚪ не в сети'}
              {a.runMinutes !== null && ` · сессия: ${a.runMinutes} мин`}
              {a.runSpins > 1 && ` · круток подряд: ${a.runSpins}`}
            </span>
            <button className="btn admin-reset-btn" onClick={() => void act(() => api.adminSeasonResetUser(a.userId))}>Обнулить в розыгрыше</button>
            <button className="btn" onClick={() => void act(() => api.adminSeasonDismissFlag(a.flagId))}>Отклонить</button>
          </div>
        ))}
        {suspicious.length === 0 && <div className="empty-note">Подозрений нет</div>}
      </div>

      <div className="card">
        <div className="shop-section-title">ПРОШЛЫЕ РОЗЫГРЫШИ</div>
        {history.map((h) => (
          <div className="season-history-row" key={h.id}>
            <b>{h.name} · {h.status === 'active' ? 'идёт' : 'завершён'}</b>
            {h.top.map((w) => (
              <div key={w.place}>
                {['🥇', '🥈', '🥉'][w.place - 1]} {w.username} — {formatMoney(w.balance)}
                {w.giftName ? ` · 🎁 ${w.giftName}${w.giftSentAt ? ' ✅' : ' ⚠️'}` : w.place <= 3 ? ' · приз не предусмотрен' : ''}
              </div>
            ))}
          </div>
        ))}
        {history.length === 0 && <div className="empty-note">Пока пусто</div>}
      </div>

      {addOpen && (
        <div className="modal-backdrop" onClick={() => setAddOpen(false)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setAddOpen(false)}>✕</button>
            <div className="modal-head">ЗАКИНУТЬ NFT</div>

            {myGiftsLoading && <div className="empty-note">Загружаю твои NFT…</div>}

            {!myGiftsLoading && myGifts !== null && (
              <>
                {myGifts.length === 0 && (
                  <div className="empty-note">
                    Уникальные NFT не найдены на твоём аккаунте. Если они есть — проверь настройки приватности подарков в Telegram
                  </div>
                )}
                {myGifts.map((g) => (
                  <div className="season-gift-row" key={g.name}>
                    <b>🎁 {g.baseName}</b>
                    <span className="gift-meta">{g.model} · {g.backdrop}</span>
                    {g.onBot ? (
                      <span className="gift-badge gift-badge-in_warehouse">Уже на складе</span>
                    ) : (
                      <button
                        className="btn gift-btn"
                        onClick={() => openTelegramLink(`https://t.me/nft/${g.name}`)}
                      >
                        Передать боту
                      </button>
                    )}
                  </div>
                ))}
                <div className="empty-note">
                  Нажми «Передать боту» — откроется подарок в Telegram, выбери «Передать» → @burnomer_bot (комиссия в звёздах).
                  После передачи вернись сюда — склад обновится сам
                </div>
              </>
            )}

            {!myGiftsLoading && manualAdd && (
              <>
                <input className="price-input price-input-modal" placeholder="gift_id"
                       value={giftForm.giftId}
                       onChange={(e) => setGiftForm({ ...giftForm, giftId: e.target.value })} />
                <input className="price-input price-input-modal" placeholder="Название"
                       value={giftForm.name}
                       onChange={(e) => setGiftForm({ ...giftForm, name: e.target.value })} />
                <input className="price-input price-input-modal" placeholder="Описание (модель/фон)"
                       value={giftForm.details ?? ''}
                       onChange={(e) => setGiftForm({ ...giftForm, details: e.target.value })} />
                <button className="btn admin-reset-btn"
                        onClick={() => void act(async () => {
                          await api.adminSeasonAddGift(giftForm);
                          setGiftForm({ giftId: '', name: '', details: '' });
                          setAddOpen(false);
                        })}>
                  ДОБАВИТЬ ВРУЧНУЮ
                </button>
              </>
            )}

            {!myGiftsLoading && (
              <button className="btn" onClick={() => setManualAdd((v) => !v)}>
                {manualAdd ? 'Скрыть ручной ввод' : 'Добавить вручную'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function GiftCard({ gift, act }: { gift: SeasonGiftInfo; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const isPending = gift.status === 'assigned' && gift.seasonId === null;
  const badge = gift.tier ? `Т${gift.tier}` : GIFT_STATUS_TEXT[gift.status];
  return (
    <div className={`card inventory-card gift-card gift-${gift.status}`}>
      <div className="inventory-card-head">
        <span className="inventory-rarity" title={gift.name}>🎁 {gift.name}</span>
        <span className={`gift-badge gift-badge-${gift.status}`}>{badge}</span>
      </div>
      <div className="inventory-card-foot">
        <span className="gift-meta">
          {isPending ? 'след. розыгрыш' : GIFT_STATUS_TEXT[gift.status]}
          {gift.sentToUsername ? ` · @${gift.sentToUsername}` : ''}
        </span>
        {gift.failReason && <span className="season-gift-fail">{gift.failReason}</span>}
      </div>
      <div className="gift-actions">
        {gift.status === 'in_warehouse' && (
          <button className="btn gift-btn" onClick={() => void act(() => api.adminSeasonDeleteGift(gift.id))}>Удалить</button>
        )}
        {gift.status === 'failed' && (
          <>
            <button className="btn gift-btn" onClick={() => void act(() => api.adminSeasonRetryGift(gift.id))}>Повторить</button>
            <button className="btn gift-btn" onClick={() => void act(() => api.adminSeasonMarkGiftSent(gift.id))}>Выдан вручную</button>
          </>
        )}
        {gift.status === 'assigned' && gift.seasonId !== null && (
          <button className="btn gift-btn" onClick={() => void act(() => api.adminSeasonMarkGiftSent(gift.id))}>Выдан вручную</button>
        )}
      </div>
    </div>
  );
}
