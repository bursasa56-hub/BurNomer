import { useState } from 'react';
import { RARITIES, formatMoney, type Rarity } from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { PlateView } from '../components/Plate';
import { haptic } from '../telegram';

export function PlateGrid({ ids, mode }: { ids: 'inventory' | 'collection'; mode?: 'compact' }) {
  const { state, setError, refresh } = useStore();
  const [busy, setBusy] = useState<number | null>(null);
  if (!state) return null;
  const plates = ids === 'inventory' ? state.inventory : state.equipped;

  const act = async (id: number, action: 'sell' | 'equip' | 'unequip') => {
    setBusy(id);
    try {
      if (action === 'sell') await api.sell(id);
      else if (action === 'equip') await api.equip(id);
      else await api.unequip(id);
      haptic('success');
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка');
    } finally {
      setBusy(null);
    }
  };

  if (plates.length === 0) {
    return <div className="empty-note">{ids === 'inventory' ? 'Инвентарь пуст — крутите номера!' : 'Слоты пусты'}</div>;
  }

  return (
    <div className="inventory-grid">
      {plates.map((p) => {
        const meta = RARITIES[p.rarity as Rarity] ?? RARITIES.common;
        return (
          <div
            key={p.id}
            className="card inventory-card"
            style={{ '--rarity': meta.color } as React.CSSProperties}
          >
            <div className="inventory-card-head">
              <span className="rarity-dot" style={{ background: meta.color }} />
              <span className="inventory-rarity">{meta.name}</span>
              <span className="inventory-price">{formatMoney(p.price)}</span>
            </div>
            <PlateView chars={p.chars} region={p.region} rarity={p.rarity as Rarity} small />
            {mode !== 'compact' && (
              <div className="inventory-actions">
                {ids === 'inventory' ? (
                  <>
                    <button className="btn btn-mini btn-equip" disabled={busy === p.id} onClick={() => void act(p.id, 'equip')}>
                      📌 В слот · +{formatMoney(p.incomePerHour)}/ч
                    </button>
                    <button className="btn btn-mini btn-sell-mini" disabled={busy === p.id} onClick={() => void act(p.id, 'sell')}>
                      Продать
                    </button>
                  </>
                ) : (
                  <button className="btn btn-mini btn-unequip" disabled={busy === p.id} onClick={() => void act(p.id, 'unequip')}>
                    ↩ Убрать из слота
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
