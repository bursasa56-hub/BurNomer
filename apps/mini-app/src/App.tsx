import { useEffect, useRef, useState } from 'react';
import { formatMoney, type SeasonGameState } from '@burnomer/shared';
import { api } from './api';
import { StoreProvider, useStore } from './state';
import { prefetchSounds } from './sounds';
import { useBackButtonImpl } from './telegram';
import { GeneratorScreen } from './screens/GeneratorScreen';
import { PlatesScreen } from './screens/PlatesScreen';
import { ShopScreen } from './screens/ShopScreen';
import { MarketScreen } from './screens/MarketScreen';
import { ProfileScreen, type ProfileSection } from './screens/ProfileScreen';
import type { AdminSection } from './screens/admin/AdminScreen';
import { IconSlot, IconStack, IconUser, IconCoin, IconClose, IconStar, IconTag } from './components/Icons';
import { Tutorial, type TutorialScreen } from './components/Tutorial';
import { SeasonIntroModal } from './components/SeasonIntro';
import { popInnerBack } from './navigation';

type Tab = 'generator' | 'plates' | 'shop' | 'market' | 'profile';

/** Season countdown: `N дн ЧЧ ч` when more than a day is left, else ЧЧ:ММ:СС */
function formatTimeLeft(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0
    ? `${d} дн ${h} ч`
    : `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Top-3 of the season leaderboard for the finished-season screen */
function SeasonSummary() {
  const [rows, setRows] = useState<
    Array<{ rank: number; username: string; balance: number; prizeGiftName?: string | null }> | null
  >(null);

  useEffect(() => {
    let cancelled = false;
    api
      .leaderboard()
      .then((r) => {
        if (!cancelled) setRows(r.entries);
      })
      .catch(() => {
        if (!cancelled) setRows([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (rows === null) return <div className="empty-note">Загрузка итогов…</div>;
  if (rows.length === 0) return <div className="empty-note">Итоги розыгрыша недоступны</div>;
  return (
    <div className="leaderboard">
      {rows.slice(0, 3).map((e) => (
        <div className={`lb-row ${e.rank <= 3 ? `lb-top lb-${e.rank}` : ''}`} key={e.rank}>
          <span className="lb-rank">{['🥇', '🥈', '🥉'][e.rank - 1] ?? e.rank}</span>
          <span className="lb-name">{e.username}</span>
          <span className="lb-value">
            {formatMoney(e.balance)}
            {e.prizeGiftName && <span className="lb-prize">🎁 {e.prizeGiftName}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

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

function Header({ onOpenProfile }: { onOpenProfile(): void }) {
  const { state, stateAt, clockOffset, mode, seasonActive, setMode } = useStore();
  const [pulse, setPulse] = useState<'up' | 'down' | null>(null);
  const balanceRef = useRef<number | null>(null);
  const balance = useAnimatedNumber(state?.user.balance ?? 0);
  const [now, setNow] = useState(Date.now());
  /** false once the Telegram profile photo fails to load → letter fallback */
  const [avatarOk, setAvatarOk] = useState(true);

  // Live per-second accrual of slot income + season timer tick
  const [, setIncomeTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => {
      setIncomeTick((n) => n + 1);
      setNow(Date.now());
    }, 1000);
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
  const seasonStatus = (state as SeasonGameState | null)?.season?.status ?? null;
  const endsAt = (state as SeasonGameState | null)?.season?.endsAt;

  return (
    <>
      <header className={`app-header ${seasonActive ? 'app-header-season' : ''}`}>
        <button className="user-block" onClick={onOpenProfile}>
          <div className="avatar">
            {avatarOk ? (
              <img
                className="avatar-img"
                src={`/api/avatar/${user.id}`}
                alt=""
                onError={() => setAvatarOk(false)}
              />
            ) : (
              initial
            )}
          </div>
          {!seasonActive && (
            <div className="user-meta">
              <span className="user-name">{name}</span>
              <span className="user-level">УРОВЕНЬ {user.level}</span>
            </div>
          )}
        </button>
        <div className="header-right">
          <div className={`balance-pill ${pulse ? `pulse-${pulse}` : ''}`}>
            <IconCoin size={16} className="balance-coin" />
            <b>{formatMoney(balance)}</b>
            {pendingLive >= 1 && <span className="pending">+{formatMoney(pendingLive)}</span>}
          </div>
          {seasonActive && (
            <div className="mode-switch">
              <button className={mode === 'main' ? 'active' : ''} onClick={() => void setMode('main')}>
                Обычный
              </button>
              <button
                className={mode === 'season' ? 'active' : ''}
                onClick={() => void setMode('season')}
              >
                Розыгрыш
              </button>
            </div>
          )}
        </div>
      </header>
      {seasonActive && mode === 'season' && endsAt != null && seasonStatus !== 'finished' && (
        <div className="season-timer">⏳ До итогов: {formatTimeLeft(endsAt - now)}</div>
      )}
    </>
  );
}

function Shell() {
  const {
    state,
    error,
    setError,
    retry,
    mode,
    setMode,
    switching,
    tutorialOpen,
    closeTutorial,
    seasonIntroOpen,
    closeSeasonIntro,
  } = useStore();
  const [tab, setTab] = useState<Tab>('generator');
  const [profileSection, setProfileSection] = useState<ProfileSection>('overview');
  /** Open tool of the admin panel (null = admin menu); lives here so the
   *  Telegram BackButton can step back: tool → admin menu → profile */
  const [adminSection, setAdminSection] = useState<AdminSection | null>(null);
  const tutorialNavigate = {
    toGenerator: () => setTab('generator'),
    toPlates: () => setTab('plates'),
    toUpgrades: () => {
      setTab('profile');
      setProfileSection('upgrades');
    },
    toProfile: () => {
      setTab('profile');
      setProfileSection('overview');
    },
    toPass: () => {
      setTab('profile');
      setProfileSection('pass');
    },
    toOverview: () => {
      setTab('generator');
      setProfileSection('overview');
    },
  };
  // Which screen the player is on — the tutorial locks them to the step's screen
  const tutorialScreen: TutorialScreen =
    tab === 'generator'
      ? 'generator'
      : tab === 'plates'
        ? 'plates'
        : tab === 'profile' && profileSection === 'upgrades'
          ? 'upgrades'
          : tab === 'profile' && profileSection === 'pass'
            ? 'pass'
            : tab === 'profile' && profileSection === 'overview'
              ? 'profile'
              : 'other';
  const tabs = TABS.filter((t) => mode !== 'season' || t.id !== 'market');
  const seasonStatus = (state as SeasonGameState | null)?.season?.status ?? null;
  // No state in season mode = the season is over (server answers state:null)
  const seasonEnded = mode === 'season' && (!state || seasonStatus === 'finished');

  // Telegram BackButton: nested view → admin tool → admin menu → profile → generator
  const backActive = tab !== 'generator';
  useEffect(() => {
    const cleanup = useBackButtonImpl(backActive, () => {
      if (popInnerBack()) return;
      if (tab === 'profile' && adminSection !== null) setAdminSection(null);
      else if (tab === 'profile' && profileSection !== 'overview') setProfileSection('overview');
      else setTab('generator');
    });
    return cleanup;
  }, [backActive, tab, profileSection, adminSection]);

  // Leaving the admin panel always reopens it on the section menu
  useEffect(() => {
    if (tab !== 'profile' || profileSection !== 'admin') setAdminSection(null);
  }, [tab, profileSection]);

  // Season mode has no market / rewards / promo / pass — leave them if the mode changed
  useEffect(() => {
    if (mode !== 'season') return;
    if (tab === 'market') setTab('generator');
    setProfileSection((s) => (s === 'rewards' || s === 'promo' || s === 'pass' ? 'overview' : s));
  }, [mode]);

  // Playtime heartbeat: main mode only, one ping per minute
  useEffect(() => {
    if (mode === 'season') return;
    const t = setInterval(() => void api.playtime().catch(() => {}), 60_000);
    return () => clearInterval(t);
  }, [mode]);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 3500);
    return () => clearTimeout(t);
  }, [error, setError]);

  return (
    <div className="app">
      <Header onOpenProfile={() => {
        setTab('profile');
        setProfileSection('overview');
      }} />
      {tutorialOpen && <div className="tutorial-spacer" />}
      {mode === 'season' && !seasonEnded && (
        <div className="season-banner">⛔ <b>Автокликеры запрещены — аккаунт будет обнулён</b></div>
      )}
      <main className="app-main">
        {switching ? (
          <div className="loading">{error ?? 'Загрузка…'}</div>
        ) : !state && mode !== 'season' ? (
          <div className="loading">
            {error ?? 'Загрузка…'}
            <div>
              <button className="btn btn-retry" onClick={() => void retry()}>
                Повторить
              </button>
            </div>
          </div>
        ) : seasonEnded ? (
          <div className="screen season-ended">
            <div className="screen-title">РОЗЫГРЫШ ЗАВЕРШЁН</div>
            <SeasonSummary />
            <div className="season-ended-note">🎁 Призы будут выданы админом в течение часа</div>
            <button className="btn btn-primary season-return-btn" onClick={() => void setMode('main')}>
              Вернуться в обычный режим
            </button>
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
                onOpenInventory={() => setTab('plates')}
              />
            </div>
            {tab === 'plates' && <PlatesScreen />}
            {tab === 'shop' && (
              <ShopScreen
                onOpenPass={() => {
                  setTab('profile');
                  setProfileSection('pass');
                }}
              />
            )}
            {tab === 'market' && <MarketScreen />}
            {tab === 'profile' && (
              <ProfileScreen
                section={profileSection}
                setSection={setProfileSection}
                adminSection={adminSection}
                setAdminSection={setAdminSection}
              />
            )}
          </>
        )}
      </main>
      {error && <div className="toast">{error}</div>}
      {/* Обучение — только в основном режиме; в розыгрыше только подсказка */}
      <Tutorial
        open={tutorialOpen && mode !== 'season'}
        onClose={closeTutorial}
        navigate={tutorialNavigate}
        screen={tutorialScreen}
      />
      <SeasonIntroModal open={seasonIntroOpen} onClose={closeSeasonIntro} />
      <nav className="tabbar">
        {tabs.map((t) => (
          <button
            key={t.id}
            data-tut={`tab-${t.id}`}
            className={`tab ${tab === t.id ? 'active' : ''}`}
            onClick={() => {
              setTab(t.id);
              // Profile always opens on the overview — inner sections are not kept
              if (t.id === 'profile') setProfileSection('overview');
            }}
          >
            <span className="tab-icon">{t.icon(22)}</span>
            <span className="tab-label">{t.label}</span>          </button>
        ))}
      </nav>
    </div>
  );
}

export default function App() {
  useEffect(() => {
    prefetchSounds();
  }, []);
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}
