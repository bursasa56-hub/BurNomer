import { useEffect, useRef, useState } from 'react';
import { formatMoney } from '@burnomer/shared';
import { StoreProvider, useStore } from './state';
import { useBackButtonImpl } from './telegram';
import { GeneratorScreen } from './screens/GeneratorScreen';
import { PlatesScreen } from './screens/PlatesScreen';
import { ShopScreen } from './screens/ShopScreen';
import { MarketScreen } from './screens/MarketScreen';
import { ProfileScreen, type ProfileSection } from './screens/ProfileScreen';
import { IconSlot, IconStack, IconUser, IconCoin, IconClose, IconStar, IconTag } from './components/Icons';

type Tab = 'generator' | 'plates' | 'shop' | 'market' | 'profile';

const TABS: Array<{ id: Tab; label: string; icon: (size: number) => React.ReactNode }> = [
  { id: 'generator', label: 'Генератор', icon: (s) => <IconSlot size={s} /> },
  { id: 'plates', label: 'Инвентарь', icon: (s) => <IconStack size={s} /> },
  { id: 'shop', label: 'Магазин', icon: (s) => <IconStar size={s} /> },
  { id: 'market', label: 'Рынок', icon: (s) => <IconTag size={s} /> },
  { id: 'profile', label: 'Профиль', icon: (s) => <IconUser size={s} /> },
];

/** Smooth count-up for the balance pill */
function useAnimatedNumber(target: number, duration = 650): number {
  const [display, setDisplay] = useState(target);
  const prevRef = useRef<number | null>(null);

  useEffect(() => {
    if (prevRef.current === null) {
      prevRef.current = target;
      setDisplay(target);
      return;
    }
    const from = prevRef.current;
    if (from === target) return;
    prevRef.current = target;
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(from + (target - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  return display;
}

function Header() {
  const { state, stateAt } = useStore();
  const [showStats, setShowStats] = useState(false);
  const [pulse, setPulse] = useState<'up' | 'down' | null>(null);
  const balanceRef = useRef<number | null>(null);
  const balance = useAnimatedNumber(state?.user.balance ?? 0);

  // Live per-second accrual of slot income
  const [, setIncomeTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setIncomeTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const target = state?.user.balance;
    if (target === undefined) return;
    const prev = balanceRef.current;
    balanceRef.current = target;
    if (prev === null || prev === target) return;
    setPulse(target > prev ? 'up' : 'down');
    const t = setTimeout(() => setPulse(null), 900);
    return () => clearTimeout(t);
  }, [state?.user.balance]);

  if (!state) return null;
  const user = state.user;
  const name = user.username ?? 'Игрок';
  const initial = (name[0] ?? 'И').toUpperCase();
  const ratePerSec = state.equipped.reduce((s, p) => s + p.incomePerHour, 0) / 3600;
  const pendingLive = Math.max(0, user.pendingIncome + ratePerSec * ((Date.now() - stateAt) / 1000));

  return (
    <header className="app-header">
      <button className="user-block" onClick={() => setShowStats(true)}>
        <div className="avatar">{initial}</div>
        <div className="user-meta">
          <span className="user-name">{name}</span>
          <span className="user-level">УРОВЕНЬ {user.level}</span>
        </div>
      </button>
      <div className="header-right">
        <div className={`balance-pill ${pulse ? `pulse-${pulse}` : ''}`}>
          <IconCoin size={16} className="balance-coin" />
          <b>{formatMoney(balance)}</b>
          {pendingLive >= 1 && <span className="pending">+{formatMoney(pendingLive)}</span>}
        </div>
      </div>
      {showStats && (
        <div className="modal-backdrop" onClick={() => setShowStats(false)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowStats(false)}>
              <IconClose size={14} />
            </button>
            <div className="modal-head">СТАТИСТИКА</div>
            <div className="detail-rows">
              <div className="detail-row">
                <span>Уровень</span>
                <b>{user.level}</b>
              </div>
              <div className="detail-row">
                <span>Всего круток</span>
                <b>{user.spins}</b>
              </div>
              <div className="detail-row">
                <span>Всего продано на</span>
                <b>{formatMoney(user.totalSold)}</b>
              </div>
              <div className="detail-row">
                <span>Номеров в коллекции</span>
                <b>{state.inventory.length + state.equipped.length}</b>
              </div>
              <div className="detail-row">
                <span>Кулдаун</span>
                <b>{(user.stats.cooldownMs / 1000).toFixed(1)} с</b>
              </div>
              <div className="detail-row">
                <span>Удача</span>
                <b>+{user.stats.luck.toFixed(1)}</b>
              </div>
              <div className="detail-row">
                <span>Слоты</span>
                <b>{user.stats.slots}</b>
              </div>
            </div>
            <div className="progress-hint">Следующий уровень: {user.spins % 50}/50 круток</div>
          </div>
        </div>
      )}
    </header>
  );
}

function Shell() {
  const { state, error, setError, retry } = useStore();
  const [tab, setTab] = useState<Tab>('generator');
  const [profileSection, setProfileSection] = useState<ProfileSection>('overview');

  // Telegram BackButton: back to generator
  const backActive = tab !== 'generator';
  useEffect(() => {
    const cleanup = useBackButtonImpl(backActive, () => {
      if (tab === 'profile' && profileSection !== 'overview') setProfileSection('overview');
      else setTab('generator');
    });
    return cleanup;
  }, [backActive, tab, profileSection]);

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
          <div className="loading">
            {error ?? 'Загрузка…'}
            <div>
              <button className="btn btn-retry" onClick={() => void retry()}>
                Повторить
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Generator stays mounted while other tabs are open so a running
                reel animation keeps going and finishes instead of resetting */}
            <div className={tab === 'generator' ? 'tab-page' : 'tab-page tab-page-hidden'}>
              <GeneratorScreen
                onOpenRewards={() => {
                  setTab('profile');
                  setProfileSection('rewards');
                }}
                onOpenUpgrades={() => {
                  setTab('profile');
                  setProfileSection('upgrades');
                }}
              />
            </div>
            {tab === 'plates' && <PlatesScreen />}
            {tab === 'shop' && <ShopScreen />}
            {tab === 'market' && <MarketScreen />}
            {tab === 'profile' && (
              <ProfileScreen section={profileSection} setSection={setProfileSection} />
            )}
          </>
        )}
      </main>
      {error && <div className="toast">{error}</div>}
      <nav className="tabbar">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`tab ${tab === t.id ? 'active' : ''}`}
            onClick={() => {
              setTab(t.id);
              // Profile always opens on the overview — inner sections are not kept
              if (t.id === 'profile') setProfileSection('overview');
            }}
          >
            <span className="tab-icon">{t.icon(22)}</span>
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
