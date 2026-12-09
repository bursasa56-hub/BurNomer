import { useState } from 'react';
import { formatMoney } from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { PlateGrid } from './PlateGrid';

export function InventoryScreen() {
  const { state } = useStore();
  if (!state) return null;
  const total = state.inventory.reduce((s, p) => s + p.price, 0);
  return (
    <div className="screen">
      <div className="screen-title">ИНВЕНТАРЬ</div>
      <div className="screen-sub">
        Номеров: {state.inventory.length} · На сумму: <b>{formatMoney(total)}</b>
      </div>
      <PlateGrid ids="inventory" />
    </div>
  );
}

export function CollectionScreen() {
  const { state, setError, refresh } = useStore();
  const [collecting, setCollecting] = useState(false);
  if (!state) return null;
  const user = state.user;
  const incomePerHour = state.equipped.reduce((s, p) => s + p.incomePerHour, 0);
  const total = state.equipped.reduce((s, p) => s + p.price, 0) + state.inventory.reduce((s, p) => s + p.price, 0);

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
          <b className="income-pending">{formatMoney(user.pendingIncome)}</b>
        </div>
        <div className="income-row">
          <span>Стоимость коллекции</span>
          <b>{formatMoney(total)}</b>
        </div>
        <button
          className="btn btn-collect"
          onClick={() => void collect()}
          disabled={collecting || user.pendingIncome <= 0}
        >
          ЗАБРАТЬ {formatMoney(user.pendingIncome)}
        </button>
      </div>

      <div className="slots-info">
        Слоты: {state.equipped.length}/{user.stats.slots} · применённые номера приносят деньги каждый час
      </div>
      <PlateGrid ids="collection" />
    </div>
  );
}
