import { useEffect, useState } from 'react';
import {
  RARITIES,
  RARITY_ORDER,
  formatMoney,
  marketPayout,
  toCyrillic,
  type MarketFilters,
  type MarketListing,
  type MarketSort,
  type PublicPlate,
  type Rarity,
} from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { PlateView } from '../components/Plate';
import { IconClose } from '../components/Icons';
import { haptic } from '../telegram';
import { PlayerProfileScreen } from './PlayerProfileScreen';

const SORTS: Array<{ id: MarketSort; label: string }> = [
  { id: 'newest', label: 'Новые' },
  { id: 'price_asc', label: 'Дешевле' },
  { id: 'price_desc', label: 'Дороже' },
  { id: 'rarity', label: 'Редкие' },
];

export function MarketScreen() {
  const { state, setError, refresh } = useStore();
  const [items, setItems] = useState<MarketListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [rarities, setRarities] = useState<Set<Rarity>>(new Set());
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const [sort, setSort] = useState<MarketSort>('newest');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [sellerId, setSellerId] = useState<number | null>(null);
  const [confirmBuy, setConfirmBuy] = useState<MarketListing | null>(null);
  const [nonce, setNonce] = useState(0);
  const [picker, setPicker] = useState(false);
  const [pick, setPick] = useState<PublicPlate | null>(null);
  const [listPrice, setListPrice] = useState('');
  const [busyList, setBusyList] = useState(false);

  // Debounced price inputs — the query refires after typing stops
  const [debouncedMin, setDebouncedMin] = useState('');
  const [debouncedMax, setDebouncedMax] = useState('');
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedMin(priceMin.trim());
      setDebouncedMax(priceMax.trim());
    }, 350);
    return () => clearTimeout(t);
  }, [priceMin, priceMax]);

  const raritiesKey = [...rarities].sort().join(',');
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const filters: MarketFilters = {
      rarities: rarities.size > 0 ? [...rarities] : undefined,
      priceMin: debouncedMin !== '' && Number.isFinite(Number(debouncedMin)) ? Number(debouncedMin) : null,
      priceMax: debouncedMax !== '' && Number.isFinite(Number(debouncedMax)) ? Number(debouncedMax) : null,
      sort,
    };
    api
      .market(filters)
      .then((r) => {
        if (!cancelled) setItems(r.items);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raritiesKey, debouncedMin, debouncedMax, sort, nonce]);

  if (!state) return null;

  if (sellerId !== null) {
    return <PlayerProfileScreen playerId={sellerId} onBack={() => setSellerId(null)} />;
  }

  const myId = state.user.id;
  const toggleRarity = (r: Rarity) => {
    haptic('light');
    setRarities((prev) => {
      const next = new Set(prev);
      if (next.has(r)) next.delete(r);
      else next.add(r);
      return next;
    });
  };

  const buy = async (l: MarketListing) => {
    if (busyId !== null) return;
    setBusyId(l.id);
    try {
      await api.marketBuy(l.id);
      haptic('success');
      setError(`Куплен номер ${toCyrillic(l.plate.chars)} ${l.plate.region}`);
      setConfirmBuy(null);
      await refresh();
      setNonce((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка покупки');
      setConfirmBuy(null);
    } finally {
      setBusyId(null);
    }
  };

  const cancel = async (l: MarketListing) => {
    if (busyId !== null) return;
    setBusyId(l.id);
    try {
      await api.marketCancel(l.id);
      haptic('success');
      await refresh();
      setNonce((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка отмены');
    } finally {
      setBusyId(null);
    }
  };

  const openPicker = () => {
    setPick(null);
    setListPrice('');
    setPicker(true);
  };

  const submitListing = async () => {
    if (!pick) return;
    const priceNum = Number(listPrice);
    if (!Number.isFinite(priceNum) || priceNum < 1) {
      setError('Укажите цену от 1 ₽');
      return;
    }
    setBusyList(true);
    try {
      await api.marketList(pick.id, Math.round(priceNum));
      haptic('success');
      setError(`Номер ${toCyrillic(pick.chars)} ${pick.region} выставлен на рынок`);
      setPicker(false);
      setPick(null);
      await refresh();
      setNonce((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка выставления');
    } finally {
      setBusyList(false);
    }
  };

  const payoutHint = pick
    ? marketPayout(Number.isFinite(Number(listPrice)) && Number(listPrice) >= 1 ? Number(listPrice) : pick.price)
    : 0;

  return (
    <div className="screen market-screen">
      <div className="screen-title">РЫНОК</div>
      <div className="screen-sub">
        {loading ? 'Загрузка…' : `${items.length} ${items.length === 1 ? 'лот' : 'лотов'} · комиссия 10%`}
      </div>

      <div className="market-panel">
        <button
          className={`btn btn-primary market-list-btn ${busyList ? 'is-loading' : ''}`}
          onClick={openPicker}
          disabled={busyList}
        >
          ВЫСТАВИТЬ НОМЕР
        </button>
        <div className="plates-toolbar">
          <div className="toolbar-row">
            <div className="toolbar-title">Редкость</div>
          </div>
          <div className="filter-chips">
            <button
              className={`filter-chip ${rarities.size === 0 ? 'on' : ''}`}
              onClick={() => setRarities(new Set())}
            >
              Все
            </button>
            {RARITY_ORDER.map((r) => {
              const meta = RARITIES[r];
              const on = rarities.has(r);
              return (
                <button
                  key={r}
                  className={`filter-chip ${on ? 'on' : ''}`}
                  style={{ '--chip-color': meta.color } as React.CSSProperties}
                  onClick={() => toggleRarity(r)}
                >
                  <span
                    className="rarity-dot"
                    style={{ '--rarity': meta.color, background: meta.color } as React.CSSProperties}
                  />
                  {meta.name}
                </button>
              );
            })}
          </div>
          <div className="toolbar-row">
            <div className="toolbar-title">Цена ₽</div>
            <input
              className="price-input"
              type="number"
              inputMode="numeric"
              min={0}
              placeholder="от"
              value={priceMin}
              onChange={(e) => setPriceMin(e.target.value)}
            />
            <span className="price-dash">—</span>
            <input
              className="price-input"
              type="number"
              inputMode="numeric"
              min={0}
              placeholder="до"
              value={priceMax}
              onChange={(e) => setPriceMax(e.target.value)}
            />
          </div>
          <div className="filter-chips">
            {SORTS.map((s) => (
              <button
                key={s.id}
                className={`filter-chip ${sort === s.id ? 'on' : ''}`}
                onClick={() => setSort(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {!loading && items.length === 0 && <div className="empty-note">Пока ничего не выставлено</div>}

        <div className="market-scroll">
          <div className="inventory-grid">
            {items.map((l) => {
              const meta = RARITIES[l.plate.rarity as Rarity] ?? RARITIES.common;
              const own = l.seller.id === myId;
              const sellerName = l.seller.username ?? `Игрок ${l.seller.id}`;
              const sellerInitial = (sellerName[0] ?? 'И').toUpperCase();
              return (
                <div
                  className="card market-card"
                  key={l.id}
                  style={{ '--rarity': meta.color } as React.CSSProperties}
                >
                  <div className="market-card-head">
                    <span className="rarity-dot" style={{ background: meta.color }} />
                    <span className="market-rarity" title={meta.name}>
                      {meta.name}
                    </span>
                    <span className="market-price">{formatMoney(l.price)}</span>
                  </div>
                  <div className="market-plate">
                    <PlateView
                      chars={l.plate.chars}
                      region={l.plate.region}
                      rarity={l.plate.rarity as Rarity}
                      quality={l.plate.quality}
                      small
                    />
                  </div>
                  <button className="market-seller" onClick={() => setSellerId(l.seller.id)}>
                    <span className="market-seller-avatar">{sellerInitial}</span>
                    <span className="market-seller-name">{sellerName}</span>
                    <span className="market-seller-level">УР {l.seller.level}</span>
                  </button>
                  <div className="market-card-foot">
                    <span className="market-quality">Качество ×{l.plate.quality.toFixed(2)}</span>
                    {own && <span className="market-own-badge">ВАШ ЛОТ</span>}
                  </div>
                  {own ? (
                    <>
                      <small className="market-payout">→ {formatMoney(marketPayout(l.price))} без комиссии</small>
                      <button
                        className={`btn btn-mini btn-unequip market-btn ${busyId === l.id ? 'is-loading' : ''}`}
                        disabled={busyId !== null}
                        onClick={() => void cancel(l)}
                      >
                        СНЯТЬ
                      </button>
                    </>
                  ) : (
                    <button
                      className={`btn btn-mini btn-primary market-btn ${busyId === l.id ? 'is-loading' : ''}`}
                      disabled={busyId !== null}
                      onClick={() => {
                        haptic('light');
                        setConfirmBuy(l);
                      }}
                    >
                      КУПИТЬ
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {picker && (
        <div className="modal-backdrop" onClick={() => setPicker(false)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setPicker(false)}>
              <IconClose size={14} />
            </button>
            {!pick ? (
              <>
                <div className="modal-head">ВЫБРАТЬ НОМЕР</div>
                {state.inventory.length === 0 ? (
                  <div className="empty-note">Нет свободных номеров — все в слотах или на рынке</div>
                ) : (
                  <div className="slot-picker-list">
                    {state.inventory.map((p) => {
                      const meta = RARITIES[p.rarity as Rarity] ?? RARITIES.common;
                      return (
                        <div className="slot-picker-row" key={p.id}>
                    <span className="rarity-dot" style={{ background: meta.color }} title={meta.name} />
                          <div className="picker-info">
                            <b>{toCyrillic(p.chars)}</b>
                            <small>
                              {p.region} · {meta.name} · качество ×{p.quality.toFixed(2)}
                            </small>
                          </div>
                          <span className="picker-price">{formatMoney(p.price)}</span>
                          <button
                            className="btn btn-primary btn-mini"
                            onClick={() => {
                              setPick(p);
                              setListPrice(String(p.price));
                            }}
                          >
                            ВЫБРАТЬ
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="modal-head">ЦЕНА ПРОДАЖИ</div>
                <PlateView
                  chars={pick.chars}
                  region={pick.region}
                  rarity={pick.rarity as Rarity}
                  quality={pick.quality}
                  small
                />
                <div className="detail-row">
                  <span>Цена, ₽</span>
                  <input
                    className="price-input price-input-modal"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    autoFocus
                    value={listPrice}
                    onChange={(e) => setListPrice(e.target.value)}
                  />
                </div>
                <div className="market-hint">
                  Комиссия рынка 10% — вы получите {formatMoney(payoutHint)}
                </div>
                <div className="card-actions">
                  <button
                    className={`btn btn-primary ${busyList ? 'is-loading' : ''}`}
                    disabled={busyList}
                    onClick={() => void submitListing()}
                  >
                    ВЫСТАВИТЬ
                  </button>
                  <button className="btn btn-keep" disabled={busyList} onClick={() => setPick(null)}>
                    НАЗАД
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {confirmBuy && (
        <div className="modal-backdrop" onClick={() => setConfirmBuy(null)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setConfirmBuy(null)}>
              <IconClose size={14} />
            </button>
            <div className="modal-head">ПОДТВЕРДИТЕ ПОКУПКУ</div>
            <div className="market-plate">
              <PlateView
                chars={confirmBuy.plate.chars}
                region={confirmBuy.plate.region}
                rarity={confirmBuy.plate.rarity as Rarity}
                quality={confirmBuy.plate.quality}
                small
              />
            </div>
            <div className="detail-rows">
              <div className="detail-row">
                <span>Цена</span>
                <b>{formatMoney(confirmBuy.price)}</b>
              </div>
              <div className="detail-row">
                <span>Продавец</span>
                <b>{confirmBuy.seller.username ?? `Игрок ${confirmBuy.seller.id}`}</b>
              </div>
              <div className="detail-row">
                <span>Ваш баланс после</span>
                <b>{formatMoney(state.user.balance - confirmBuy.price)}</b>
              </div>
            </div>
            <div className="card-actions">
              <button
                className={`btn btn-primary ${busyId === confirmBuy.id ? 'is-loading' : ''}`}
                disabled={busyId !== null}
                onClick={() => void buy(confirmBuy)}
              >
                ПОДТВЕРДИТЬ
              </button>
              <button className="btn btn-keep" disabled={busyId !== null} onClick={() => setConfirmBuy(null)}>
                ОТМЕНА
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
