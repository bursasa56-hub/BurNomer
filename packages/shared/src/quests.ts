export type QuestMode = 'sum' | 'max';

export interface QuestDef {
  id: string;
  title: string;
  icon: string;
  xp: number;
  target: number;
  /** sum — progress accumulates; max — progress = best value (streak, per-day count) */
  mode: QuestMode;
}

export const DAILY_QUESTS: QuestDef[] = [
  { id: 'login', title: 'Зайди в игру', icon: '🎮', xp: 300, target: 1, mode: 'max' },
  { id: 'spin_50', title: 'Прокрути генератор 50 раз', icon: '🎰', xp: 300, target: 50, mode: 'sum' },
  { id: 'sell_market', title: 'Продай номер на рынке', icon: '🏷️', xp: 300, target: 1, mode: 'sum' },
  { id: 'buy_market', title: 'Купи номер на рынке', icon: '🛒', xp: 300, target: 1, mode: 'sum' },
  { id: 'slots_200k', title: 'Заработай 200 000₽ на слотах', icon: '💰', xp: 300, target: 200_000, mode: 'sum' },
  { id: 'sales_100k', title: 'Заработай 100 000₽ с продаж', icon: '📈', xp: 300, target: 100_000, mode: 'sum' },
  { id: 'collect_income', title: 'Собери доход со слотов', icon: '🏦', xp: 300, target: 1, mode: 'sum' },
  { id: 'activate_buff', title: 'Активируй любой баф', icon: '⚗️', xp: 300, target: 1, mode: 'sum' },
  { id: 'buy_upgrade', title: 'Прокачай любое улучшение', icon: '⚙️', xp: 300, target: 1, mode: 'sum' },
  { id: 'rare_plate', title: 'Поймай редкий номер или выше', icon: '🌟', xp: 300, target: 1, mode: 'sum' },
  { id: 'equip_plate', title: 'Экипируй номер в слот', icon: '📍', xp: 300, target: 1, mode: 'sum' },
  { id: 'play_30m', title: 'Отыграй 30 минут', icon: '⏱️', xp: 300, target: 30, mode: 'sum' },
];

export const WEEKLY_QUESTS: QuestDef[] = [
  { id: 'dailies_6', title: 'Выполни 6 ежедневных заданий за день', icon: '📋', xp: 1000, target: 6, mode: 'max' },
  { id: 'spins_500', title: 'Прокрути 500 номеров за неделю', icon: '🎰', xp: 1000, target: 500, mode: 'sum' },
  { id: 'streak_3', title: 'Заходи в игру 3 дня подряд', icon: '🔥', xp: 1000, target: 3, mode: 'max' },
  { id: 'sell_10', title: 'Продай 10 номеров на рынке', icon: '🏷️', xp: 1000, target: 10, mode: 'sum' },
  { id: 'slots_500k', title: 'Заработай 500 000₽ на слотах', icon: '💰', xp: 1000, target: 500_000, mode: 'sum' },
];

export const ALL_QUESTS: QuestDef[] = [...DAILY_QUESTS, ...WEEKLY_QUESTS];

/** 'd:YYYY-MM-DD' (server-local) / 'w:YYYY-Wnn' (ISO week, Monday start) */
export function questPeriodKey(scope: 'daily' | 'weekly', now: Date = new Date()): string {
  if (scope === 'daily') {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `d:${y}-${m}-${d}`;
  }
  const { year, week } = isoWeekOfYear(now);
  return `w:${year}-W${String(week).padStart(2, '0')}`;
}

function isoWeekOfYear(date: Date): { year: number; week: number } {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dayNum + 3);
  const isoYear = d.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(isoYear, 0, 4));
  const fDayNum = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - fDayNum + 3);
  const week = 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
  return { year: isoYear, week };
}
