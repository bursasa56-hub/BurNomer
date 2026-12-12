import { useEffect, useState } from 'react';
import { formatMoney, type HistoryItem, type PublicPlate } from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { UpgradesScreen } from './UpgradesScreen';
import { LeaderboardScreen } from './LeaderboardScreen';
import { RewardsScreen } from './RewardsScreen';
import {
  IconArrowLeft,
  IconArrowRight,
  IconBolt,
  IconGift,
  IconTrophy,
  IconWallet,
} from '../components/Icons';

export type ProfileSection = 'overview' | 'rewards' | 'upgrades' | 'top';

interface ProfileScreenProps {
  section: ProfileSection;
  setSection(s: ProfileSection): void;
}

export function ProfileScreen({ section, setSection }: ProfileScreenProps) {
  const { state } = useStore();
  const [history, setHistory] = useState<HistoryItem[] | null>(null);

  useEffect(() => {
    if (history) return;
    api
      .history()
      .then((r) => setHistory(r.items))
      .catch(() => setHistory([]));
  }, [history]);

  if (!state) return null;

  if (section !== 'overview') {
    return (
      <div className="screen profile-section">
        <button className="section-back" onClick={() => setSection('overview')}>
          <IconArrowLeft size={16} />
          В профиль
        </button>
        {section === 'rewards' && <RewardsScreen />}
        {section === 'upgrades' && <UpgradesScreen />}
        {section === 'top' && <LeaderboardScreen />}
      </div>
    );
  }

  const user = state.user;
  const plates: PublicPlate[] = [...state.inventory, ...state.equipped];
  const best = plates.reduce<PublicPlate | null>((b, p) => (!b || p.price > b.price ? p : b), null);
  const spent = history?.reduce((s, i) => s + i.spent, 0) ?? 0;
  const collectionValue = plates.reduce((s, p) => s + p.price, 0);
  // Прибыль = продано + текущая стоимость коллекции − потрачено на крутки
  const profit = history === null ? null : user.totalSold + collectionValue - spent;
  const levelProgress = user.spins % 50;

  const name = user.username ?? 'Игрок';
  const initial = (name[0] ?? 'И').toUpperCase();

  return (
    <div className="screen profile-screen">
      <div className="card profile-hero">
        <div className="avatar avatar-lg">{initial}</div>
        <div className="profile-hero-meta">
          <span className="profile-name">{name}</span>
          <span className="profile-level">
            УРОВЕНЬ {user.level} · {levelProgress}/50
          </span>
          <div className="level-progress">
            <div className="level-progress-fill" style={{ width: `${(levelProgress / 50) * 100}%` }} />
          </div>
        </div>
        <div className="profile-balance">
          <span className="profile-balance-label">Баланс</span>
          <b>{formatMoney(user.balance)}</b>
        </div>
      </div>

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
      </div>

      <div className="menu-list">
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
        <button className="menu-item" onClick={() => setSection('upgrades')}>
          <span className="menu-icon menu-icon-green">
            <IconBolt size={18} />
          </span>
          <span className="menu-text">
            <span className="menu-title">Прокачка</span>
            <span className="menu-sub">Скорость, удача, мультипрокрутка, слоты</span>
          </span>
          <IconArrowRight size={16} className="menu-arrow" />
        </button>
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

      <div className="card income-mini">
        <span className="menu-icon menu-icon-green">
          <IconWallet size={18} />
        </span>
        <div className="income-mini-rows">
          <div className="income-row">
            <span>Всего продано на</span>
            <b>{formatMoney(user.totalSold)}</b>
          </div>
          <div className="income-row">
            <span>Доход со слотов</span>
            <b>+{formatMoney(user.pendingIncome)}</b>
          </div>
        </div>
      </div>
    </div>
  );
}
