import { useState } from 'react';
import { BRANCHES, UPGRADE_NODES_BY_BRANCH, canBuyNode, formatMoney, type UpgradeNode } from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { haptic } from '../telegram';

function HexNode({
  node,
  status,
  onBuy,
}: {
  node: UpgradeNode;
  status: 'purchased' | 'available' | 'locked';
  onBuy: (node: UpgradeNode) => void;
}) {
  return (
    <button
      className={`hex hex-${status}`}
      onClick={() => status === 'available' && onBuy(node)}
      disabled={status !== 'available'}
    >
      <span className="hex-icon">{node.icon}</span>
      <span className="hex-title">{node.title}</span>
      {status === 'purchased' && <span className="hex-check">✓</span>}
      {status === 'available' && <span className="hex-cost">{formatMoney(node.cost)}</span>}
      {status === 'locked' && <span className="hex-lock">🔒</span>}
    </button>
  );
}

export function UpgradesScreen() {
  const { state, setError, refresh } = useStore();
  const [busy, setBusy] = useState<string | null>(null);
  if (!state) return null;
  const purchased = state.upgrades;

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
        Баланс: <b>{formatMoney(state.user.balance)}</b>
      </div>

      {BRANCHES.map((branch) => {
        const nodes = UPGRADE_NODES_BY_BRANCH[branch.id];
        return (
          <div className="branch" key={branch.id}>
            <div className="branch-head">
              <span className="branch-icon">{branch.icon}</span>
              <span className="branch-name" style={{ color: branch.color }}>
                {branch.name}
              </span>
            </div>
            <div className="branch-chain">
              {nodes.map((node, i) => {
                const status: 'purchased' | 'available' | 'locked' = purchased.includes(node.id)
                  ? 'purchased'
                  : canBuyNode(purchased, node.id)
                    ? 'available'
                    : 'locked';
                return (
                  <div className="chain-item" key={node.id}>
                    {i > 0 && <span className="chain-link" />}
                    <HexNode node={node} status={status} onBuy={(n) => void buy(n)} />
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      <div className="stats-strip">
        <div>⚡ Кулдаун: {(state.user.stats.cooldownMs / 1000).toFixed(1)} с</div>
        <div>🍀 Удача: +{state.user.stats.luck.toFixed(1)}</div>
        <div>🔢 Слоты: {state.user.stats.slots}</div>
        <div>🎯 За раз: ×{state.user.stats.maxSpins}</div>
      </div>
    </div>
  );
}
