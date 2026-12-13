import { useCallback, useEffect, useState } from 'react';
import {
  SHOP_CATALOG,
  SHOP_ITEMS,
  formatMoney,
  type AdminPlayerPreview,
  type AdminResetResult,
  type AdminStats,
  type PromoCodeInfo,
  type PromoKind,
  type ShopItemId,
} from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { IconCopy, IconClose } from '../components/Icons';
import { haptic } from '../telegram';

function promoTitle(p: PromoCodeInfo): string {
  if (p.kind === 'money') return `Деньги · ${formatMoney(p.amount)}`;
  const item = p.itemId ? SHOP_ITEMS[p.itemId] : undefined;
  return `Предмет · ${item ? item.name : p.itemId ?? '?'}${p.amount > 1 ? ` ×${p.amount}` : ''}`;
}

export function AdminScreen() {
  const { setError } = useStore();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [promos, setPromos] = useState<PromoCodeInfo[]>([]);
  const [kind, setKind] = useState<PromoKind>('money');
  const [itemId, setItemId] = useState<ShopItemId>('luck_x2');
  const [amount, setAmount] = useState('100000');
  const [qty, setQty] = useState('1');
  const [maxUses, setMaxUses] = useState('1');
  const [customCode, setCustomCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<PromoCodeInfo | null>(null);

  // Reset player progress flow: username → preview → confirm
  const [resetUsername, setResetUsername] = useState('');
  const [resetCandidate, setResetCandidate] = useState<AdminPlayerPreview | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetDone, setResetDone] = useState<AdminResetResult | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, p] = await Promise.all([api.adminStats(), api.adminPromos()]);
      setStats(s);
      setPromos(p.promos);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка загрузки');
    }
  }, [setError]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    if (busy) return;
    setBusy(true);
    setCreated(null);
    try {
      const promo = await api.adminCreatePromo({
        kind,
        itemId: kind === 'item' ? itemId : null,
        amount: kind === 'money' ? Number(amount) : Number(qty),
        maxUses: Number(maxUses) || 1,
        code: customCode.trim() || undefined,
      });
      haptic('success');
      setCreated(promo);
      setCustomCode('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка создания');
    } finally {
      setBusy(false);
    }
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      haptic('light');
      setError(`Скопировано: ${code}`);
    } catch {
      setError(code);
    }
  };

  const num = (v: string) => Number(v);

  const findResetPlayer = async () => {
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
      setError(e instanceof Error ? e.message : 'Игрок не найден');
    } finally {
      setResetBusy(false);
    }
  };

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
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка сброса');
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <div className="screen">
      <div className="screen-title">АДМИН-ПАНЕЛЬ</div>
      <div className="screen-sub">Статистика бота и промокоды</div>

      <div className="stat-grid">
        <div className="card stat-card">
          <span className="stat-value">{stats?.users ?? '—'}</span>
          <span className="stat-label">Игроков (+{stats?.newUsers24h ?? 0} за 24ч)</span>
        </div>
        <div className="card stat-card">
          <span className="stat-value">{stats?.spins ?? '—'}</span>
          <span className="stat-label">Круток (+{stats?.spins24h ?? 0} за 24ч)</span>
        </div>
        <div className="card stat-card">
          <span className="stat-value">{stats?.plates ?? '—'}</span>
          <span className="stat-label">Номеров у игроков</span>
        </div>
        <div className="card stat-card">
          <span className="stat-value">{stats?.activeListings ?? '—'}</span>
          <span className="stat-label">Активных лотов</span>
        </div>
        <div className="card stat-card">
          <span className="stat-value">{stats?.marketSales ?? '—'}</span>
          <span className="stat-label">Продаж на рынке</span>
        </div>
        <div className="card stat-card">
          <span className="stat-value">{stats ? formatMoney(stats.totalSold) : '—'}</span>
          <span className="stat-label">Всего продано на</span>
        </div>
      </div>

      <div className="card admin-create">
        <div className="modal-head">НОВЫЙ ПРОМОКОД</div>
        <div className="filter-chips">
          <button className={`filter-chip ${kind === 'money' ? 'on' : ''}`} onClick={() => setKind('money')}>
            💰 Деньги
          </button>
          <button className={`filter-chip ${kind === 'item' ? 'on' : ''}`} onClick={() => setKind('item')}>
            ⭐ Предмет
          </button>
        </div>

        {kind === 'money' ? (
          <div className="detail-row">
            <span>Сумма, ₽</span>
            <input
              className="price-input price-input-modal"
              type="number"
              inputMode="numeric"
              min={1}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
        ) : (
          <>
            <div className="detail-row">
              <span>Предмет</span>
              <select
                className="promo-select"
                value={itemId}
                onChange={(e) => setItemId(e.target.value as ShopItemId)}
              >
                {SHOP_CATALOG.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.priceStars}⭐
                  </option>
                ))}
              </select>
            </div>
            <div className="detail-row">
              <span>Количество</span>
              <input
                className="price-input price-input-modal"
                type="number"
                inputMode="numeric"
                min={1}
                max={100}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
              />
            </div>
          </>
        )}

        <div className="detail-row">
          <span>Активаций</span>
          <input
            className="price-input price-input-modal"
            type="number"
            inputMode="numeric"
            min={1}
            value={maxUses}
            onChange={(e) => setMaxUses(e.target.value)}
          />
        </div>
        <div className="detail-row">
          <span>Код (опц.)</span>
          <input
            className="price-input price-input-modal"
            type="text"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            maxLength={24}
            placeholder="случайный"
            value={customCode}
            onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
          />
        </div>

        <button
          className={`btn btn-primary btn-daily-claim ${busy ? 'is-loading' : ''}`}
          disabled={busy || (kind === 'money' && (!Number.isFinite(num(amount)) || num(amount) < 1))}
          onClick={() => void create()}
        >
          СОЗДАТЬ
        </button>

        {created && (
          <button className="promo-success promo-code-created" onClick={() => void copyCode(created.code)}>
            <span className="promo-success-icon">
              <IconCopy size={14} />
            </span>
            Код: <b>{created.code}</b> — нажмите, чтобы скопировать
          </button>
        )}
      </div>

      <div className="card admin-reset">
        <div className="modal-head">СБРОС ПРОГРЕССА ИГРОКА</div>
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
            <button className="btn admin-reset-btn" onClick={() => setConfirmReset(true)}>
              СБРОСИТЬ ПРОГРЕСС
            </button>
          </>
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

      <div className="modal-head admin-list-head">ПРОМОКОДЫ ({promos.length})</div>
      {promos.length === 0 ? (
        <div className="empty-note">Промокодов ещё нет</div>
      ) : (
        <div className="admin-promo-list">
          {promos.map((p) => (
            <div className="card admin-promo-row" key={p.id}>
              <button className="admin-promo-code" onClick={() => void copyCode(p.code)}>
                {p.code}
              </button>
              <span className="admin-promo-title">{promoTitle(p)}</span>
              <span className={`admin-promo-uses ${p.uses >= p.maxUses ? 'is-exhausted' : ''}`}>
                {p.uses}/{p.maxUses}
              </span>
            </div>
          ))}
        </div>
      )}

      {confirmReset && resetCandidate && (
        <div className="modal-backdrop" onClick={() => setConfirmReset(false)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setConfirmReset(false)}>
              <IconClose size={14} />
            </button>
            <div className="modal-head">ТОЧНО СБРОСИТЬ?</div>
            <div className="admin-reset-preview">
              <span>
                Игрок: <b>@{resetCandidate.username}</b> (ID {resetCandidate.id})
              </span>
              <span>
                Будет удалено: <b>{resetCandidate.plates}</b> номеров, <b>{resetCandidate.spins}</b> круток, вся
                прокачка и <b>{formatMoney(resetCandidate.balance)}</b> баланса
              </span>
              <span>Игрок начнёт с 50 000 ₽ и нулевым уровнем. Отменить это нельзя.</span>
            </div>
            <div className="card-actions">
              <button
                className={`btn admin-reset-btn ${resetBusy ? 'is-loading' : ''}`}
                disabled={resetBusy}
                onClick={() => void doReset()}
              >
                ДА, ОБНУЛИТЬ
              </button>
              <button className="btn btn-keep" disabled={resetBusy} onClick={() => setConfirmReset(false)}>
                ОТМЕНА
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
