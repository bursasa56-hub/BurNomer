import { useEffect, useState } from 'react';
import { formatMoney, MAX_PASS_LEVEL, type HistoryItem, type PublicPlate } from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { UpgradesScreen } from './UpgradesScreen';
import { LeaderboardScreen } from './LeaderboardScreen';
import { PlayerProfileScreen } from './PlayerProfileScreen';
import { RewardsScreen } from './RewardsScreen';
import { PassScreen } from './PassScreen';
import { HistoryScreen } from './HistoryScreen';
import { PromoScreen } from './PromoScreen';
import { ReferralScreen } from './ReferralScreen';
import { SupportScreen } from './SupportScreen';
import { AdminScreen, type AdminSection } from './admin/AdminScreen';
import { useInnerBack } from '../navigation';
import {
  IconAlert,
  IconArrowLeft,
  IconArrowRight,
  IconBolt,
  IconChart,
  IconClock,
  IconGift,
  IconTarget,
  IconTag,
  IconTrophy,
} from '../components/Icons';

export type ProfileSection = 'overview' | 'pass' | 'rewards' | 'upgrades' | 'history' | 'top' | 'promo' | 'referral' | 'support' | 'admin';

interface ProfileScreenProps {
  section: ProfileSection;
  setSection(s: ProfileSection): void;
  /** Open tool of the admin panel; null = the admin section menu */
  adminSection: AdminSection | null;
  setAdminSection(s: AdminSection | null): void;
}

/** Statistics — rendered right under the profile hero card. History is fetched
 *  lazily here so the overview stays light (fast even on weak phones) */
function ProfileStats() {
  const { state, pendingPlateIds } = useStore();
  const [history, setHistory] = useState<HistoryItem[] | null>(null);

  useEffect(() => {
    api
      .history()
      .then((r) => setHistory(r.items))
      .catch(() => setHistory([]));
  }, []);

  if (!state) return null;
  const user = state.user;
  // plates whose spin animation is still running are hidden until reveal —
  // same rule as the inventory screen
  const plates: PublicPlate[] = [...state.inventory, ...state.equipped].filter((p) => !pendingPlateIds.has(p.id));
  const best = plates.reduce<PublicPlate | null>((b, p) => (!b || p.price > b.price ? p : b), null);
  const spent = history?.reduce((s, i) => s + i.spent, 0) ?? 0;
  const collectionValue = plates.reduce((s, p) => s + p.price, 0);
  // Прибыль = продано + текущая стоимость коллекции − потрачено на крутки
  const profit = history === null ? null : user.totalSold + collectionValue - spent;

  return (
    <div className="stat-grid">
      <div className="card stat-card">
        <span className="stat-value">{user.spins}</span>
        <span className="stat-label">Генераций</span>
      </div>
      <div className="card stat-card">
        <span className="stat-value">{plates.length}</span>
        <span className="stat-label">Номеров сохранено</span>
      </div>
      <div className="card stat-card">
        <span className="stat-value">{best ? formatMoney(best.price) : '—'}</span>
        <span className="stat-label">{best ? `Лучший номер · ${best.chars} ${best.region}` : 'Лучший номер'}</span>
      </div>
      <div className={`card stat-card ${profit === null ? '' : profit >= 0 ? 'stat-good' : 'stat-bad'}`}>
        <span className="stat-value">{profit === null ? '—' : formatMoney(profit)}</span>
        <span className="stat-label">Общая прибыль</span>
      </div>
      <div className="card stat-card">
        <span className="stat-value">{formatMoney(user.totalSold)}</span>
        <span className="stat-label">Продано всего</span>
      </div>
    </div>
  );
}

export function ProfileScreen({ section, setSection, adminSection, setAdminSection }: ProfileScreenProps) {
  const { state, mode, openTutorial, seasonActive } = useStore();
  const [viewPlayerId, setViewPlayerId] = useState<number | null>(null);

  // Leaving the top section always returns to the leaderboard on re-entry
  useEffect(() => {
    if (section !== 'top') setViewPlayerId(null);
  }, [section]);

  // Telegram BackButton inside a player profile → back to the leaderboard
  useInnerBack(section === 'top' && viewPlayerId !== null, () => setViewPlayerId(null));

  if (!state) return null;

  if (section !== 'overview') {
    // Inside an admin tool the top button returns to the admin menu first
    const inAdminTool = section === 'admin' && adminSection !== null;
    return (
      <div className="screen profile-section">
        <button
          className="section-back"
          onClick={() => {
            if (inAdminTool) setAdminSection(null);
            else setSection('overview');
          }}
        >
          <IconArrowLeft size={16} />
          {inAdminTool ? 'В админку' : 'В профиль'}
        </button>
        {section === 'pass' && mode !== 'season' && <PassScreen />}
        {section === 'rewards' && mode !== 'season' && <RewardsScreen />}
        {section === 'upgrades' && <UpgradesScreen />}
        {section === 'history' && <HistoryScreen />}
        {section === 'top' &&
          (viewPlayerId !== null ? (
            <PlayerProfileScreen playerId={viewPlayerId} backLabel="В топ" onBack={() => setViewPlayerId(null)} />
          ) : (
            <LeaderboardScreen onOpenPlayer={(id) => setViewPlayerId(id)} />
          ))}
        {section === 'promo' && mode !== 'season' && <PromoScreen />}
        {section === 'referral' && mode !== 'season' && <ReferralScreen />}
        {section === 'support' && <SupportScreen />}
        {section === 'admin' && <AdminScreen section={adminSection} setSection={setAdminSection} />}
      </div>
    );
  }

  const user = state.user;
  const xpInLevel = user.level >= MAX_PASS_LEVEL ? 1000 : user.passXp % 1000;
  // The hero card opens the battle pass — only meaningful while a pass runs
  // (in the raffle mode the pass section does not exist at all)
  const canOpenPass = mode !== 'season' && state.passActive;

  const name = user.username ?? 'Игрок';
  const initial = (name[0] ?? 'И').toUpperCase();

  return (
    <div className="screen profile-screen">
      <button
        className={`card profile-hero profile-hero-tap ${canOpenPass ? '' : 'is-static'}`}
        data-tut="profile-hero"
        onClick={() => {
          if (!canOpenPass) return;
          setSection('pass');
        }}
      >
        <div className="avatar avatar-lg">
          {initial}
          <img
            className="avatar-img"
            src={`/api/avatar/${user.id}`}
            alt=""
            onError={(ev) => {
              ev.currentTarget.style.display = 'none';
            }}
          />
        </div>
        <div className="profile-hero-meta">
          <span className="profile-name">{name}</span>
          <span className="profile-level">
            УРОВЕНЬ {user.level} · {user.level >= MAX_PASS_LEVEL ? 'MAX' : `${xpInLevel}/1000`}
          </span>
          <div className="level-progress">
            <div className="level-progress-fill" style={{ width: `${(xpInLevel / 1000) * 100}%` }} />
          </div>
        </div>
        <div className="profile-balance">
          <span className="profile-balance-label">Баланс</span>
          <b>{formatMoney(user.balance)}</b>
        </div>
        {canOpenPass && state.passBadge && <span className="menu-badge">ПАСС</span>}
        {canOpenPass && state.passClaimable > 0 && <span className="menu-badge">{state.passClaimable}</span>}
        {canOpenPass && <IconArrowRight size={16} className="menu-arrow profile-hero-arrow" />}
      </button>

      <ProfileStats />

      <div className="menu-list">
        {mode !== 'season' && (
          <button className="menu-item" onClick={() => setSection('rewards')}>
            <span className="menu-icon menu-icon-gold">
              <IconGift size={18} />
            </span>
            <span className="menu-text">
              <span className="menu-title">Награды</span>
              <span className="menu-sub">Ежедневные награды за вход</span>
            </span>
            {state.daily && !state.daily.claimedToday && state.daily.reward !== null && (
              <span className="menu-badge">+{formatMoney(state.daily.reward)}</span>
            )}
            <IconArrowRight size={16} className="menu-arrow" />
          </button>
        )}
        <button className="menu-item" data-tut="menu-upgrades" onClick={() => setSection('upgrades')}>
          <span className="menu-icon menu-icon-green">
            <IconBolt size={18} />
          </span>
          <span className="menu-text">
            <span className="menu-title">Прокачка</span>
            <span className="menu-sub">Скорость, удача, мультипрокрутка, слоты, инвентарь</span>
          </span>
          <IconArrowRight size={16} className="menu-arrow" />
        </button>
        <button className="menu-item" onClick={() => setSection('history')}>
          <span className="menu-icon menu-icon-blue">
            <IconClock size={18} />
          </span>
          <span className="menu-text">
            <span className="menu-title">История</span>
            <span className="menu-sub">Все генерации: что выпало и продано</span>
          </span>
          <IconArrowRight size={16} className="menu-arrow" />
        </button>
        {/* The onboarding teaches the main game — not available inside the raffle */}
        {mode !== 'season' && (
          <button className="menu-item" onClick={openTutorial}>
            <span className="menu-icon menu-icon-gold">
              <IconTarget size={18} />
            </span>
            <span className="menu-text">
              <span className="menu-title">Обучение</span>
              <span className="menu-sub">Как играть: крутки, слоты, прокачка</span>
            </span>
            <IconArrowRight size={16} className="menu-arrow" />
          </button>
        )}
        {mode !== 'season' && (
          <button className="menu-item" onClick={() => setSection('promo')}>
            <span className="menu-icon menu-icon-blue">
              <IconTag size={18} />
            </span>
            <span className="menu-text">
              <span className="menu-title">Активировать промокод</span>
              <span className="menu-sub">Введите код и получите награду</span>
            </span>
            <IconArrowRight size={16} className="menu-arrow" />
          </button>
        )}
        {mode !== 'season' && (
          <button className="menu-item" onClick={() => setSection('referral')}>
            <span className="menu-icon menu-icon-green">
              <IconGift size={18} />
            </span>
            <span className="menu-text">
              <span className="menu-title">Реферальная система</span>
              <span className="menu-sub">Приглашай друзей — получай 50 000 и баффы</span>
            </span>
            <IconArrowRight size={16} className="menu-arrow" />
          </button>
        )}
        <button className="menu-item" onClick={() => setSection('support')}>
          <span className="menu-icon menu-icon-blue">
            <IconAlert size={18} />
          </span>
          <span className="menu-text">
            <span className="menu-title">Сообщить об ошибке</span>
            <span className="menu-sub">Опиши проблему или пришли скриншот</span>
          </span>
          <IconArrowRight size={16} className="menu-arrow" />
        </button>
        {user.isAdmin && (
          <button className="menu-item" onClick={() => setSection('admin')}>
            <span className="menu-icon menu-icon-blue">
              <IconChart size={18} />
            </span>
            <span className="menu-text">
              <span className="menu-title">Админ-панель</span>
              <span className="menu-sub">Статистика, промокоды, рассылка, розыгрыш</span>
            </span>
            {seasonActive && <span className="menu-badge">РОЗЫГРЫШ</span>}
            <IconArrowRight size={16} className="menu-arrow" />
          </button>
        )}
        <button className="menu-item" onClick={() => setSection('top')}>
          <span className="menu-icon menu-icon-gold">
            <IconTrophy size={18} />
          </span>
          <span className="menu-text">
            <span className="menu-title">Топ игроков</span>
            <span className="menu-sub">Рейтинг по балансу и коллекции</span>
          </span>
          <IconArrowRight size={16} className="menu-arrow" />
        </button>
      </div>
    </div>
  );
}
