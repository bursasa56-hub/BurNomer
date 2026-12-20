import { useEffect, useMemo, useState } from 'react';
import {
  RARITIES,
  RARITY_ORDER,
  SHOP_ITEMS,
  activeBuffs,
  canActivate,
  detectModifiers,
  describeModifiers,
  formatMoney,
  marketPayout,
  moneyMultiplier,
  toCyrillic,
  type PublicPlate,
  type Rarity,
  type ShopItemId,
} from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { PlateView } from '../components/Plate';
import { IconClose, IconPlus } from '../components/Icons';
import { haptic } from '../telegram';
import { MODIFIER_ICONS } from '../icons';
import { BuffChip, itemBigIcon } from './ShopScreen';

function PlateDetailModal({
  plate,
  onClose,
  onChanged,
}: {
  plate: PublicPlate;
  onClose(): void;
  onChanged(): Promise<void>;
}) {
  const { state, setError, markPlatesSold, clockOffset } = useStore();
  const [busy, setBusy] = useState(false);
  const [listing, setListing] = useState(false);
  const [listPrice, setListPrice] = useState('');
  const meta = RARITIES[plate.rarity as Rarity] ?? RARITIES.common;
  const mods = describeModifiers(detectModifiers(plate.chars, plate.quality), plate.quality);
  // server-aligned time: buff expiry comes from the server clock
  const serverNow = Date.now() + clockOffset;
  const sellPrice =
    state && moneyMultiplier(state.buffs, serverNow) > 1
      ? Math.round(plate.price * moneyMultiplier(state.buffs, serverNow))
      : null;
  const priceNum = Number(listPrice);
  const payout = marketPayout(Number.isFinite(priceNum) && priceNum >= 1 ? priceNum : plate.price);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      haptic('success');
      await onChanged();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка');
    } finally {
      setBusy(false);
    }
  };

  const submitListing = () => {
    if (!Number.isFinite(priceNum) || priceNum < 1) {
      setError('Укажите цену от 1 ₽');
      return;
    }
    void act(async () => {
      await api.marketList(plate.id, Math.round(priceNum));
      setError(`Номер ${toCyrillic(plate.chars)} ${plate.region} выставлен на рынок`);
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose}>
          <IconClose size={14} />
        </button>
        <div className="modal-head" style={{ color: meta.color }}>
          {meta.name} · {formatMoney(plate.price)}
        </div>
        <PlateView
          chars={plate.chars}
          region={plate.region}
          rarity={plate.rarity as Rarity}
          quality={plate.quality}
          small
        />
        <div className="detail-rows">
          <div className="detail-row">
            <span>Получен</span>
            <b>{new Date(plate.createdAt).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}</b>
          </div>
          <div className="detail-row">
            <span>Качество</span>
            <b>×{plate.quality.toFixed(2)}</b>
          </div>
          <div className="detail-row">
            <span>Статус</span>
            <b>{plate.equipped ? 'В слоте' : 'В инвентаре'}</b>
          </div>
          <div className="detail-row">
            <span>Доход в слоте</span>
            <b>+{formatMoney(plate.incomePerHour)}/ч</b>
          </div>
          {mods.map((m) => (
            <div className="detail-row" key={m.id}>
              <span>
                {MODIFIER_ICONS[m.id] ?? '✦'} {m.label}
              </span>
              <b className={m.mult >= 1 ? 'mod-up' : 'mod-down'}>×{m.mult.toFixed(2).replace(/0$/, '')}</b>
            </div>
          ))}
        </div>
        {listing ? (
          <>
            <div className="detail-row">
              <span>Цена продажи, ₽</span>
              <input
                className="price-input price-input-modal"
                type="number"
                inputMode="numeric"
                min={1}
                autoFocus
                placeholder={String(plate.price)}
                value={listPrice}
                onChange={(e) => setListPrice(e.target.value)}
              />
            </div>
            <div className="market-hint">Комиссия рынка 10% — вы получите {formatMoney(payout)}</div>
            <div className="card-actions">
              <button
                className={`btn btn-primary ${busy ? 'is-loading' : ''}`}
                disabled={busy}
                onClick={submitListing}
              >
                ВЫСТАВИТЬ · {formatMoney(Number.isFinite(priceNum) && priceNum >= 1 ? priceNum : plate.price)}
              </button>
              <button className="btn btn-keep" disabled={busy} onClick={() => setListing(false)}>
                НАЗАД
              </button>
            </div>
          </>
        ) : (
          <div className="card-actions">
            <button
              className={`btn btn-primary ${busy ? 'is-loading' : ''}`}
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await api.sell(plate.id);
                  markPlatesSold([plate.id]);
                })
              }
            >
              ПРОДАТЬ
              {sellPrice !== null && (
                <>
                  {' '}
                  · {formatMoney(sellPrice)} <span className="mult-badge">×2</span>
                </>
              )}
            </button>
            <button className="btn btn-keep" disabled={busy} onClick={() => setListing(true)}>
              НА РЫНОК
            </button>
            {plate.equipped ? (
              <button className="btn btn-unequip" disabled={busy} onClick={() => void act(() => api.unequip(plate.id))}>
                УБРАТЬ ИЗ СЛОТА
              </button>
            ) : (
              <button className="btn btn-keep" disabled={busy} onClick={() => void act(() => api.equip(plate.id))}>
                В СЛОТ
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function PlatesScreen() {
  const { state, setError, refresh, markPlatesSold, stateAt, pendingPlateIds, clockOffset } = useStore();
  const [rarityFilter, setRarityFilter] = useState<Rarity | 'all'>('all');
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [detail, setDetail] = useState<PublicPlate | null>(null);
  const [picker, setPicker] = useState(false);
  const [equipping, setEquipping] = useState<number | null>(null);
  const [collecting, setCollecting] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [activating, setActivating] = useState<ShopItemId | null>(null);
  /** Buff waiting for the activation confirmation */
  const [confirmBuff, setConfirmBuff] = useState<ShopItemId | null>(null);
  const [now, setNow] = useState(Date.now());

  // 1s ticker for buff countdowns
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // Buff expiry timestamps are server time — align the ticking clock with the
  // server (clockOffset) so a skewed device clock never stretches the countdown
  const serverNow = now + clockOffset;

  // The grid shows only free plates — equipped ones live in the slots panel.
  // Plates whose spin animation is still running stay hidden until it ends.
  const plates = useMemo(() => {
    if (!state) return [];
    const visible = state.inventory.filter((p) => !pendingPlateIds.has(p.id));
    const filtered = rarityFilter === 'all' ? visible : visible.filter((p) => p.rarity === rarityFilter);
    const sorted = [...filtered];
    if (rarityFilter !== 'all') sorted.sort((a, b) => b.price - a.price);
    else sorted.sort((a, b) => b.createdAt - a.createdAt);
    return sorted;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, rarityFilter, pendingPlateIds]);

  if (!state) return null;
  const user = state.user;
  const allPlates = [...state.equipped, ...state.inventory];
  const slots = user.stats.slots;
  const moneyMult = moneyMultiplier(state.buffs, serverNow);
  // While a ×2 money buff runs, slot income accrues at double rate
  const incomePerHour = state.equipped.reduce((s, p) => s + p.incomePerHour, 0) * moneyMult;
  const total = allPlates.reduce((s, p) => s + p.price, 0);
  const selectedTotal = plates.filter((p) => selected.has(p.id)).reduce((s, p) => s + p.price, 0) * moneyMult;
  const pickerPlates = [...state.inventory].sort((a, b) => b.price - a.price);

  // Live per-second accrual of slot income
  const [, setIncomeTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setIncomeTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const pendingLive = Math.max(
    0,
    user.pendingIncome + (incomePerHour / 3600) * ((Date.now() - stateAt) / 1000),
  );

  const toggle = (id: number) => {
    haptic('light');
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const collect = async () => {
    setCollecting(true);
    try {
      await api.collect();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка');
    } finally {
      setCollecting(false);
    }
  };

  const bulkSell = async () => {
    if (selected.size === 0) return;
    const ids = [...selected];
    setBulkBusy(true);
    try {
      const res = await api.sellBulk(ids);
      haptic('success');
      markPlatesSold(ids);
      setError(`Продано ${res.sold} шт. на ${formatMoney(res.total)}`);
      setSelected(new Set());
      setSelectMode(false);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка продажи');
    } finally {
      setBulkBusy(false);
    }
  };

  const equipPlate = async (p: PublicPlate) => {
    setEquipping(p.id);
    try {
      await api.equip(p.id);
      haptic('success');
      await refresh();
      setPicker(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка');
    } finally {
      setEquipping(null);
    }
  };

  const activateBuff = async (itemId: ShopItemId) => {
    if (activating) return;
    setActivating(itemId);
    try {
      await api.activateItem(itemId);
      haptic('success');
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка активации');
    } finally {
      setActivating(null);
    }
  };

  const ownedItems = state ? state.items.filter((i) => i.qty > 0) : [];
  const runningBuffs = state ? activeBuffs(state.buffs, serverNow) : [];
  const ownedQty = new Map(ownedItems.map((i) => [i.itemId, i.qty]));
  // Same rule as the server: free plates only, equipped and listed ones take no place
  const inventoryCap = user.stats.inventoryCap;
  const inventoryCount = state.inventory.length;
  const capacityPct = Math.min(100, (inventoryCount / Math.max(1, inventoryCap)) * 100);
  const confirmItem = confirmBuff ? SHOP_ITEMS[confirmBuff] : null;

  return (
    <div className="screen">
      <div className="screen-title">ИНВЕНТАРЬ</div>
      <div className="capacity-line">
        <span>Вместимость инвентаря</span>
        <b className={inventoryCount >= inventoryCap ? 'is-full' : ''}>
          {inventoryCount}/{inventoryCap}
        </b>
      </div>
      <div className="capacity-bar">
        <div className="capacity-fill" style={{ width: `${capacityPct}%` }} />
      </div>

      <div className="collection-scroll">
      <div className="card income-card">
        <div className="income-row">
          <span>Доход</span>
          <b>
            {formatMoney(incomePerHour)}/ч
            {moneyMult > 1 && <span className="mult-badge">×2</span>}
          </b>
        </div>
        <div className="income-row">
          <span>Накоплено</span>
          <b className="income-pending">{formatMoney(pendingLive)}</b>
        </div>
        <div className="income-row">
          <span>Вся коллекция ({allPlates.length} шт.)</span>
          <b>{formatMoney(total)}</b>
        </div>
        <button
          className={`btn btn-primary btn-collect ${collecting ? 'is-loading' : ''}`}
          onClick={() => void collect()}
          disabled={collecting || pendingLive < 1}
        >
          ЗАБРАТЬ {formatMoney(pendingLive)}
        </button>
      </div>

      <div className="card slots-card">
        <div className="slots-head">
          <span className="slots-title">
            СЛОТЫ · {state.equipped.length}/{slots}
          </span>
          <span className="slots-income">+{formatMoney(incomePerHour)}/ч</span>
        </div>
        <div className="slots-grid">
          {Array.from({ length: slots }, (_, i) => {
            const p = state.equipped[i];
            if (p) {
              const meta = RARITIES[p.rarity as Rarity] ?? RARITIES.common;
              return (
                <button
                  key={p.id}
                  className="slot-tile occupied"
                  style={{ '--rarity': meta.color } as React.CSSProperties}
                  onClick={() => setDetail(p)}
                >
                  <PlateView chars={p.chars} region={p.region} rarity={p.rarity as Rarity} quality={p.quality} />
                  <span className="slot-tile-income">+{formatMoney(p.incomePerHour)}/ч</span>
                </button>
              );
            }
            return (
              <button
                key={`empty-${i}`}
                className="slot-tile empty"
                onClick={() => setPicker(true)}
                disabled={pickerPlates.length === 0}
                title={pickerPlates.length === 0 ? 'Сначала крутите номера' : 'Поставить номер'}
              >
                <IconPlus size={20} />
                <span>Пусто</span>
              </button>
            );
          })}
        </div>
      </div>

      {(ownedItems.length > 0 || runningBuffs.length > 0) && (
        <div className="buffs-inventory">
          <div className="shop-section-title">МОИ БАФФЫ</div>
          {runningBuffs.length > 0 && (
            <div className="buff-chips">
              {runningBuffs.map((b) => (
                <BuffChip key={b.category} itemId={b.itemId} expiresAt={b.expiresAt} now={serverNow} />
              ))}
            </div>
          )}
          {ownedItems.length === 0 ? (
            <div className="empty-note">Нет баффов для активации — купи их в магазине</div>
          ) : (
            <div className="shop-owned-grid">
              {ownedItems.map(({ itemId, qty }) => {
                const item = SHOP_ITEMS[itemId];
                const check = canActivate(state.items, state.buffs, itemId, serverNow);
                const locked = !check.ok;
                return (
                  <button
                    key={itemId}
                    className={`card shop-owned-card ${locked ? 'locked' : ''}`}
                    disabled={locked || activating !== null}
                    onClick={() => setConfirmBuff(itemId)}
                  >
                    <span className="shop-owned-icon">{itemBigIcon(item)}</span>
                    <span className="shop-owned-qty">×{qty}</span>
                    <span className="shop-owned-name">{item.name}</span>
                    <span className="shop-owned-action">{locked ? 'Уже активен' : 'Нажми, чтобы активировать'}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Buff activation always asks first — a paid item burns on use */}
      {confirmItem && (
        <div className="modal-backdrop" onClick={() => setConfirmBuff(null)}>
          <div className="modal card buff-confirm" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setConfirmBuff(null)}>
              <IconClose size={14} />
            </button>
            <div className="modal-head">АКТИВИРОВАТЬ БАФФ?</div>
            <div className="buff-confirm-body">
              <span className="buff-confirm-icon">{itemBigIcon(confirmItem, 44)}</span>
              <b>{confirmItem.name}</b>
              <span className="buff-confirm-desc">{confirmItem.description}</span>
              <span className="buff-confirm-qty">Осталось: ×{ownedQty.get(confirmItem.id) ?? 0}</span>
            </div>
            <div className="card-actions">
              <button
                className="btn btn-primary"
                onClick={() => {
                  const id = confirmItem.id;
                  setConfirmBuff(null);
                  void activateBuff(id);
                }}
              >
                АКТИВИРОВАТЬ
              </button>
              <button className="btn btn-keep" onClick={() => setConfirmBuff(null)}>
                ОТМЕНА
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="plates-toolbar">
        <div className="toolbar-row">
          <div className="toolbar-title">Фильтр по редкости</div>
          <button
            className={`btn btn-mini ${selectMode ? 'btn-selecting' : ''}`}
            onClick={() => {
              setSelectMode((v) => !v);
              setSelected(new Set());
            }}
          >
            {selectMode ? 'Отмена' : 'Выбрать'}
          </button>
        </div>
        <div className="filter-chips">
          <button
            className={`filter-chip ${rarityFilter === 'all' ? 'on' : ''}`}
            onClick={() => setRarityFilter('all')}
          >
            Все
          </button>
          {RARITY_ORDER.map((r) => {
            const meta = RARITIES[r];
            const count = state.inventory.filter((p) => p.rarity === r).length;
            return (
              <button
                key={r}
                className={`filter-chip ${rarityFilter === r ? 'on' : ''}`}
                style={{ '--chip-color': meta.color } as React.CSSProperties}
                onClick={() => setRarityFilter(rarityFilter === r ? 'all' : r)}
              >
                <span className="rarity-dot" style={{ '--rarity': meta.color, background: meta.color } as React.CSSProperties} />
                {meta.name} · {count}
              </button>
            );
          })}
        </div>
        {selectMode && (
          <button
            className={`btn btn-primary ${bulkBusy ? 'is-loading' : ''}`}
            disabled={bulkBusy || selected.size === 0}
            onClick={() => void bulkSell()}
          >
            ПРОДАТЬ ({selected.size}) · {formatMoney(selectedTotal)}
            {moneyMult > 1 && <span className="mult-badge">×2</span>}
          </button>
        )}
      </div>

      {plates.length === 0 ? (
        <div className="empty-note">
          {state.inventory.length === 0
            ? allPlates.length === 0
              ? 'Пока нет номеров — крути генератор!'
              : 'Свободных номеров нет — все в слотах'
            : 'Нет номеров с выбранной редкостью'}
        </div>
      ) : (
        <div className="inventory-grid">
          {plates.map((p) => {
            const meta = RARITIES[p.rarity as Rarity] ?? RARITIES.common;
            const isSel = selected.has(p.id);
            return (
              <div
                key={p.id}
                className={`card inventory-card ${isSel ? 'selected' : ''}`}
                style={{ '--rarity': meta.color } as React.CSSProperties}
                onClick={() => (selectMode ? toggle(p.id) : setDetail(p))}
              >
                {selectMode && <div className={`select-check ${isSel ? 'on' : ''}`}>{isSel ? '✓' : ''}</div>}
                <div className="inventory-card-head">
                  <span className="rarity-dot" style={{ background: meta.color }} />
                  <span className="inventory-rarity" title={meta.name}>
                    {meta.name}
                  </span>
                  <span className="inventory-price">{formatMoney(p.price)}</span>
                </div>
                <PlateView
                  chars={p.chars}
                  region={p.region}
                  rarity={p.rarity as Rarity}
                  quality={p.quality}
                  small
                />
                <div className="inventory-card-foot">
                  <span className="inventory-quality">Качество ×{p.quality.toFixed(2)}</span>
                </div>
                <div className="inventory-card-date">{new Date(p.createdAt).toLocaleDateString('ru-RU')}</div>
              </div>
            );
          })}
        </div>
      )}
      </div>

      {detail && <PlateDetailModal plate={detail} onClose={() => setDetail(null)} onChanged={refresh} />}

      {picker && (
        <div className="modal-backdrop" onClick={() => setPicker(false)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setPicker(false)}>
              <IconClose size={14} />
            </button>
            <div className="modal-head">ПОСТАВИТЬ В СЛОТ</div>
            {pickerPlates.length === 0 ? (
              <div className="empty-note">Свободных номеров нет — все в слотах</div>
            ) : (
              <div className="slot-picker-list">
                {pickerPlates.map((p) => {
                  const meta = RARITIES[p.rarity as Rarity] ?? RARITIES.common;
                  return (
                    <div className="slot-picker-row" key={p.id}>
                      <span className="rarity-dot" style={{ background: meta.color }} />
                      <div className="picker-info">
                        <b>{toCyrillic(p.chars)}</b>
                        <small>
                          {p.region} · {meta.name} · качество ×{p.quality.toFixed(2)}
                        </small>
                      </div>
                      <span className="picker-price">{formatMoney(p.price)}</span>
                      <button
                        className={`btn btn-primary btn-mini ${equipping === p.id ? 'is-loading' : ''}`}
                        disabled={equipping === p.id}
                        onClick={() => void equipPlate(p)}
                      >
                        В СЛОТ
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
