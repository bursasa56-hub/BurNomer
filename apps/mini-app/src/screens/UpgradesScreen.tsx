import { useState } from 'react';
import { BRANCHES, UPGRADE_NODES_BY_BRANCH, formatMoney, type UpgradeNode } from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { haptic } from '../telegram';

export function UpgradesScreen() {
  const { state, setError, refresh } = useStore();
  const [busy, setBusy] = useState<string | null>(null);
  if (!state) return null;
  const purchased = state.upgrades;
  const balance = state.user.balance;

  const buy = async (node: UpgradeNode) => {
    setBusy(node.id);
    try {
      await api.upgrade(node.id);
      haptic('success');
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка покупки');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="screen">
      <div className="screen-title">ПРОКАЧКА</div>
      <div className="screen-sub">
        Баланс: <b>{formatMoney(balance)}</b>
      </div>

      {BRANCHES.map((branch) => {
        const nodes = UPGRADE_NODES_BY_BRANCH[branch.id];
        const bought = nodes.filter((n) => purchased.includes(n.id));
        const next = nodes.find((n) => !purchased.includes(n.id));
        return (
          <div className="card branch-card" key={branch.id}>
            <div className="branch-card-head">
              <span
                className="branch-card-icon"
                style={{ color: branch.color, borderColor: `${branch.color}55` }}
              >
                {branch.icon}
              </span>
              <span className="branch-card-name" style={{ color: branch.color }}>
                {branch.name}
              </span>
              <span className="branch-card-level">
                УР. {bought.length}/{nodes.length}
              </span>
            </div>
            {next ? (
              <div className="branch-next">
                <div className="branch-next-info">
                  <span className="branch-next-title">{next.title}</span>
                  <span className="branch-next-cost">{formatMoney(next.cost)}</span>
                </div>
                <button
                  className={`btn btn-primary btn-mini btn-upgrade ${busy === next.id ? 'is-loading' : ''}`}
                  disabled={busy === next.id || balance < next.cost}
                  title={
                    balance < next.cost
                      ? `Не хватает ${formatMoney(next.cost - balance)}`
                      : 'Прокачать'
                  }
                  onClick={() => void buy(next)}
                >
                  ПРОКАЧАТЬ
                </button>
              </div>
            ) : (
              <div className="branch-max">МАКС. УРОВЕНЬ</div>
            )}
          </div>
        );
      })}

      <div className="stats-strip">
        <div>
          <span className="stat-label">Кулдаун</span>
          <span className="stat-value">{(state.user.stats.cooldownMs / 1000).toFixed(1)} с</span>
        </div>
        <div>
          <span className="stat-label">Удача</span>
          <span className="stat-value">+{state.user.stats.luck.toFixed(1)}</span>
        </div>
        <div>
          <span className="stat-label">Слоты</span>
          <span className="stat-value">{state.user.stats.slots}</span>
        </div>
        <div>
          <span className="stat-label">За раз</span>
          <span className="stat-value">×{state.user.stats.maxSpins}</span>
        </div>
        <div>
          <span className="stat-label">Инвентарь</span>
          <span className="stat-value">{state.user.stats.inventoryCap}</span>
        </div>
      </div>
    </div>
  );
}
