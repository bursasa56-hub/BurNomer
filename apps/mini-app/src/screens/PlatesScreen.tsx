import { useEffect, useMemo, useState } from 'react';
import {
  RARITIES,
  RARITY_ORDER,
  detectModifiers,
  describeModifiers,
  formatMoney,
  type PublicPlate,
  type Rarity,
} from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { PlateView } from '../components/Plate';
import { IconClose, IconPlus } from '../components/Icons';
import { haptic } from '../telegram';
import { MODIFIER_ICONS } from '../icons';

function PlateDetailModal({
  plate,
  onClose,
  onChanged,
}: {
  plate: PublicPlate;
  onClose(): void;
  onChanged(): Promise<void>;
}) {
  const { setError, markPlatesSold } = useStore();
  const [busy, setBusy] = useState(false);
  const meta = RARITIES[plate.rarity as Rarity] ?? RARITIES.common;
  const mods = describeModifiers(detectModifiers(plate.chars, plate.quality), plate.quality);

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
      </div>
    </div>
  );
}

export function PlatesScreen() {
  const { state, setError, refresh, markPlatesSold, stateAt } = useStore();
  const [rarityFilter, setRarityFilter] = useState<Rarity | 'all'>('all');
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [detail, setDetail] = useState<PublicPlate | null>(null);
  const [picker, setPicker] = useState(false);
  const [equipping, setEquipping] = useState<number | null>(null);
  const [collecting, setCollecting] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  // The grid shows only free plates — equipped ones live in the slots panel
  const plates = useMemo(() => {
    if (!state) return [];
    const filtered = rarityFilter === 'all' ? state.inventory : state.inventory.filter((p) => p.rarity === rarityFilter);
    const sorted = [...filtered];
    if (rarityFilter !== 'all') sorted.sort((a, b) => b.price - a.price);
    else sorted.sort((a, b) => b.createdAt - a.createdAt);
    return sorted;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, rarityFilter]);

  if (!state) return null;
  const user = state.user;
  const allPlates = [...state.equipped, ...state.inventory];
  const slots = user.stats.slots;
  const incomePerHour = state.equipped.reduce((s, p) => s + p.incomePerHour, 0);
  const total = allPlates.reduce((s, p) => s + p.price, 0);
  const selectedTotal = plates.filter((p) => selected.has(p.id)).reduce((s, p) => s + p.price, 0);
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

  return (
    <div className="screen">
      <div className="screen-title">КОЛЛЕКЦИЯ</div>

      <div className="card income-card">
        <div className="income-row">
          <span>Доход</span>
          <b>{formatMoney(incomePerHour)}/ч</b>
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
                  <span className="inventory-rarity">{meta.name}</span>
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
                  <span>{new Date(p.createdAt).toLocaleDateString('ru-RU')}</span>
                  <span className={p.equipped ? 'status-slot' : 'status-inv'}>
                    {p.equipped ? 'В слоте' : 'Инвентарь'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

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
                        <b>{p.chars}</b>
                        <small>
                          {p.region} · {meta.name}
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
