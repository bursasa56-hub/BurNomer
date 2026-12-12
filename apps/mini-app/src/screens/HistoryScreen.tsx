import { useEffect, useState } from 'react';
import { RARITIES, formatMoney, type HistoryItem, type Rarity } from '@burnomer/shared';
import { api } from '../api';

const OUTCOME_LABEL: Record<string, string> = {
  kept: 'Сохранён',
  auto_sold: 'Автопродан',
  sold_later: 'Продан позже',
};

const OUTCOME_CLASS: Record<string, string> = {
  kept: 'outcome-kept',
  auto_sold: 'outcome-sold',
  sold_later: 'outcome-sold',
};

export function HistoryScreen() {
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .history()
      .then((r) => setItems(r.items))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, []);

  const spentTotal = items.reduce((s, i) => s + i.spent, 0);
  const earned = items.filter((i) => i.outcome !== 'kept').reduce((s, i) => s + i.price, 0);

  return (
    <div className="screen">
      <div className="screen-title">ИСТОРИЯ</div>
      <div className="screen-sub">{items.length} генераций</div>

      <div className="history-summary">
        <div className="info-chip">
          <span className="info-chip-label">Потрачено</span>
          <span className="info-chip-value" style={{ '--chip-color': 'var(--red)' } as React.CSSProperties}>
            −{formatMoney(spentTotal)}
          </span>
        </div>
        <div className="info-chip">
          <span className="info-chip-label">Выручено</span>
          <span className="info-chip-value" style={{ '--chip-color': 'var(--green-bright)' } as React.CSSProperties}>
            +{formatMoney(earned)}
          </span>
        </div>
      </div>

      {loading && <div className="empty-note">Загрузка…</div>}
      {!loading && items.length === 0 && <div className="empty-note">История пуста</div>}

      <div className="history-scroll">
        <div className="history-list">
          {items.map((h) => {
            const meta = RARITIES[h.rarity as Rarity] ?? RARITIES.common;
            return (
              <div className="card history-row" key={h.id} style={{ '--rarity': meta.color } as React.CSSProperties}>
                <span className="rarity-dot" style={{ background: meta.color }} />
                <div className="history-plate">
                  <span className="history-chars">{h.chars}</span>
                  <span className="history-region">{h.region}</span>
                </div>
                <div className="history-meta">
                  <span className="history-rarity">{meta.name}</span>
                  <span className={`history-badge ${OUTCOME_CLASS[h.outcome] ?? ''}`}>
                    {OUTCOME_LABEL[h.outcome] ?? h.outcome}
                  </span>
                </div>
                <div className="history-money">
                  <b>{formatMoney(h.price)}</b>
                  <small>−{formatMoney(h.spent)}</small>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
