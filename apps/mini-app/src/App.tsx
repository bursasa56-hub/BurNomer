import { useEffect, useState } from 'react';
import { formatMoney } from '@burnomer/shared';
import { StoreProvider, useStore } from './state';
import { GeneratorScreen } from './screens/GeneratorScreen';
import { InventoryScreen, CollectionScreen } from './screens/Screens';
import { UpgradesScreen } from './screens/UpgradesScreen';
import { LeaderboardScreen } from './screens/LeaderboardScreen';

type Tab = 'generator' | 'inventory' | 'collection' | 'upgrades' | 'top';

const TABS: Array<{ id: Tab; label: string; icon: string }> = [
  { id: 'generator', label: 'Крутилка', icon: '🎰' },
  { id: 'inventory', label: 'Инвентарь', icon: '📦' },
  { id: 'collection', label: 'Коллекция', icon: '🗂' },
  { id: 'upgrades', label: 'Прокачка', icon: '⚡' },
  { id: 'top', label: 'Топ', icon: '🏆' },
];

function Header() {
  const { state } = useStore();
  if (!state) return null;
  return (
    <div className="app-header">
      <div className="balance">
        💰 <b>{formatMoney(state.user.balance)}</b>
      </div>
      {state.user.pendingIncome > 0 && (
        <div className="pending">🗂 +{formatMoney(state.user.pendingIncome)}</div>
      )}
    </div>
  );
}

function Shell() {
  const { state, error, setError } = useStore();
  const [tab, setTab] = useState<Tab>('generator');

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 3500);
    return () => clearTimeout(t);
  }, [error, setError]);

  return (
    <div className="app">
      <Header />
      <main className="app-main">
        {!state ? (
          <div className="loading">Загрузка…</div>
        ) : (
          <>
            {tab === 'generator' && <GeneratorScreen />}
            {tab === 'inventory' && <InventoryScreen />}
            {tab === 'collection' && <CollectionScreen />}
            {tab === 'upgrades' && <UpgradesScreen />}
            {tab === 'top' && <LeaderboardScreen />}
          </>
        )}
      </main>
      {error && <div className="toast">{error}</div>}
      <nav className="tabbar">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`tab ${tab === t.id ? 'active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            <span className="tab-icon">{t.icon}</span>
            <span className="tab-label">{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}
