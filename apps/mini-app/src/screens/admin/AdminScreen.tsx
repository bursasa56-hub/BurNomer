import { useState, type ReactNode } from 'react';
import {
  IconAlert,
  IconArrowRight,
  IconBox,
  IconChart,
  IconClock,
  IconLock,
  IconMegaphone,
  IconPlus,
  IconTag,
  IconTrophy,
} from '../../components/Icons';
import { useStore } from '../../state';
import { haptic } from '../../telegram';
import { AdminBroadcastSection } from './AdminBroadcastSection';
import { AdminPromosSection } from './AdminPromosSection';
import { AdminResetSection } from './AdminResetSection';
import { AdminStatsSection } from './AdminStatsSection';
import { SeasonCreateSection } from './SeasonCreateSection';
import { SeasonCurrentSection } from './SeasonCurrentSection';
import { SeasonHistorySection } from './SeasonHistorySection';
import { SeasonResetSection } from './SeasonResetSection';
import { SeasonSuspiciousSection } from './SeasonSuspiciousSection';
import { SeasonWarehouseSection } from './SeasonWarehouseSection';

export type AdminTab = 'main' | 'season';

export type AdminSection =
  | 'stats'
  | 'promos'
  | 'broadcast'
  | 'reset'
  | 'season-current'
  | 'season-create'
  | 'season-warehouse'
  | 'season-suspicious'
  | 'season-reset'
  | 'season-history';

interface SectionDef {
  id: AdminSection;
  title: string;
  sub: string;
  icon: (size: number) => ReactNode;
  color: 'green' | 'gold' | 'blue';
}

const MAIN_SECTIONS: SectionDef[] = [
  { id: 'stats', title: 'Статистика', sub: 'Игроки, крутки, номера, рынок', icon: (s) => <IconChart size={s} />, color: 'blue' },
  { id: 'promos', title: 'Промокоды', sub: 'Создать код и посмотреть активации', icon: (s) => <IconTag size={s} />, color: 'green' },
  { id: 'broadcast', title: 'Рассылка', sub: 'Сообщения всем игрокам и шаблоны', icon: (s) => <IconMegaphone size={s} />, color: 'gold' },
  { id: 'reset', title: 'Сброс аккаунта', sub: 'Обнулить прогресс игрока в обычном режиме', icon: (s) => <IconLock size={s} />, color: 'blue' },
];

const SEASON_SECTIONS: SectionDef[] = [
  { id: 'season-current', title: 'Текущий розыгрыш', sub: 'Статус, участники, призы, завершение', icon: (s) => <IconTrophy size={s} />, color: 'gold' },
  { id: 'season-create', title: 'Создать розыгрыш', sub: 'Длительность, призы топ-3, запуск', icon: (s) => <IconPlus size={s} />, color: 'green' },
  { id: 'season-warehouse', title: 'Склад NFT', sub: 'Подарки бота и пополнение склада', icon: (s) => <IconBox size={s} />, color: 'blue' },
  { id: 'season-suspicious', title: 'Подозрительные', sub: 'Автокликеры: профиль, обнуление, откат', icon: (s) => <IconAlert size={s} />, color: 'gold' },
  { id: 'season-reset', title: 'Сброс в розыгрыше', sub: 'Обнулить игроку режим розыгрыша', icon: (s) => <IconLock size={s} />, color: 'blue' },
  { id: 'season-history', title: 'История розыгрышей', sub: 'Топы прошлых розыгрышей', icon: (s) => <IconClock size={s} />, color: 'green' },
];

interface AdminScreenProps {
  /** Open section; null = the section menu */
  section: AdminSection | null;
  setSection(s: AdminSection | null): void;
}

/** Unified admin panel: «Обычный / Розыгрыш» switcher + a section menu —
 *  every tool opens in its own screen */
export function AdminScreen({ section, setSection }: AdminScreenProps) {
  const { seasonActive } = useStore();
  const [tab, setTab] = useState<AdminTab>('main');

  if (section) {
    switch (section) {
      case 'stats':
        return <AdminStatsSection />;
      case 'promos':
        return <AdminPromosSection />;
      case 'broadcast':
        return <AdminBroadcastSection />;
      case 'reset':
        return <AdminResetSection />;
      case 'season-current':
        return <SeasonCurrentSection setSection={setSection} />;
      case 'season-create':
        return <SeasonCreateSection setSection={setSection} />;
      case 'season-warehouse':
        return <SeasonWarehouseSection />;
      case 'season-suspicious':
        return <SeasonSuspiciousSection />;
      case 'season-reset':
        return <SeasonResetSection />;
      case 'season-history':
        return <SeasonHistorySection />;
    }
  }

  const sections = tab === 'season' ? SEASON_SECTIONS : MAIN_SECTIONS;
  return (
    <div className="admin-menu">
      <div className="screen-title">АДМИН-ПАНЕЛЬ</div>
      <div className="mode-switch pp-mode-switch admin-switch">
        <button className={tab === 'main' ? 'active' : ''} onClick={() => setTab('main')}>
          Обычный
        </button>
        <button className={tab === 'season' ? 'active' : ''} onClick={() => setTab('season')}>
          Розыгрыш
        </button>
      </div>
      <div className="menu-list">
        {sections.map((s) => (
          <button
            key={s.id}
            className="menu-item"
            onClick={() => {
              haptic('light');
              setSection(s.id);
            }}
          >
            <span className={`menu-icon menu-icon-${s.color}`}>{s.icon(18)}</span>
            <span className="menu-text">
              <span className="menu-title">{s.title}</span>
              <span className="menu-sub">{s.sub}</span>
            </span>
            {s.id === 'season-current' && seasonActive && <span className="menu-badge">ИДЁТ</span>}
            <IconArrowRight size={16} className="menu-arrow" />
          </button>
        ))}
      </div>
    </div>
  );
}
