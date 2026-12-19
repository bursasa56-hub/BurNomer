import { useEffect, useState, type ReactNode } from 'react';
import {
  IconAlert,
  IconArrowRight,
  IconChart,
  IconChat,
  IconClock,
  IconGift,
  IconLock,
  IconMegaphone,
  IconPlus,
  IconTag,
  IconTrophy,
} from '../../components/Icons';
import { api } from '../../api';
import { useStore } from '../../state';
import { haptic } from '../../telegram';
import { AdminBroadcastSection } from './AdminBroadcastSection';
import { AdminDiscountsSection } from './AdminDiscountsSection';
import { AdminPassSection } from './AdminPassSection';
import { AdminPromosSection } from './AdminPromosSection';
import { AdminResetSection } from './AdminResetSection';
import { AdminStatsSection } from './AdminStatsSection';
import { AdminSupportScreen } from './AdminSupportScreen';
import { SeasonCreateSection } from './SeasonCreateSection';
import { SeasonCurrentSection } from './SeasonCurrentSection';
import { SeasonHistorySection } from './SeasonHistorySection';
import { SeasonResetSection } from './SeasonResetSection';
import { SeasonSuspiciousSection } from './SeasonSuspiciousSection';

export type AdminTab = 'main' | 'season';

export type AdminSection =
  | 'stats'
  | 'promos'
  | 'broadcast'
  | 'pass-edit'
  | 'discounts'
  | 'reset'
  | 'support'
  | 'season-current'
  | 'season-create'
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
  { id: 'pass-edit', title: 'Боевой пропуск', sub: 'Награды уровней, запуск пасса', icon: (s) => <IconGift size={s} />, color: 'gold' },
  { id: 'discounts', title: 'Скидки', sub: 'Скидки на товары магазина и пасс', icon: (s) => <IconTag size={s} />, color: 'green' },
  { id: 'support', title: 'Поддержка', sub: 'Обращения игроков и ответы на них', icon: (s) => <IconChat size={s} />, color: 'green' },
  { id: 'reset', title: 'Сброс аккаунта', sub: 'Обнулить прогресс игрока в обычном режиме', icon: (s) => <IconLock size={s} />, color: 'blue' },
];

const SEASON_SECTIONS: SectionDef[] = [
  { id: 'season-current', title: 'Текущий розыгрыш', sub: 'Статус, участники, призы, завершение', icon: (s) => <IconTrophy size={s} />, color: 'gold' },
  { id: 'season-create', title: 'Создать розыгрыш', sub: 'Длительность, призы топ-3, запуск', icon: (s) => <IconPlus size={s} />, color: 'green' },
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
  /** Unread player tickets for the «Поддержка» badge */
  const [supportUnread, setSupportUnread] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .adminSupportUnread()
        .then((r) => {
          if (alive) setSupportUnread(r.unread);
        })
        .catch(() => {});
    void load();
    const t = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  if (section) {
    switch (section) {
      case 'stats':
        return <AdminStatsSection />;
      case 'promos':
        return <AdminPromosSection />;
      case 'broadcast':
        return <AdminBroadcastSection />;
      case 'pass-edit':
        return <AdminPassSection />;
      case 'discounts':
        return <AdminDiscountsSection />;
      case 'reset':
        return <AdminResetSection />;
      case 'support':
        return <AdminSupportScreen />;
      case 'season-current':
        return <SeasonCurrentSection setSection={setSection} />;
      case 'season-create':
        return <SeasonCreateSection setSection={setSection} />;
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
            {s.id === 'support' && supportUnread > 0 && <span className="menu-badge">{supportUnread}</span>}
            <IconArrowRight size={16} className="menu-arrow" />
          </button>
        ))}
      </div>
    </div>
  );
}
