export type QuestMode = 'sum' | 'max';
import { formatMoney } from './economy';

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
  { id: 'sell', title: 'Просто продай номер', icon: '🤝', xp: 300, target: 1, mode: 'sum' },
  { id: 'buy_market', title: 'Купи номер на рынке', icon: '🛒', xp: 300, target: 1, mode: 'sum' },
  { id: 'slots_200k', title: 'Заработай 200 000₽ на слотах', icon: '💰', xp: 300, target: 200_000, mode: 'sum' },
  { id: 'sales_100k', title: 'Заработай 100 000₽ с продаж', icon: '📈', xp: 300, target: 100_000, mode: 'sum' },
  { id: 'sell_on_market', title: 'Продай номер на рынке', icon: '🏷️', xp: 300, target: 1, mode: 'sum' },
  { id: 'collect_income', title: 'Собери доход со слотов', icon: '🏦', xp: 300, target: 1, mode: 'sum' },
  { id: 'buy_upgrade', title: 'Прокачай любое улучшение', icon: '⚙️', xp: 300, target: 1, mode: 'sum' },
  { id: 'rare_plate', title: 'Поймай редкий номер или выше', icon: '🌟', xp: 300, target: 1, mode: 'sum' },
  { id: 'equip_plate', title: 'Экипируй номер в слот', icon: '📍', xp: 300, target: 1, mode: 'sum' },
  { id: 'play_30m', title: 'Отыграй 30 минут', icon: '⏱️', xp: 300, target: 30, mode: 'sum' },
];

export const WEEKLY_QUESTS: QuestDef[] = [
  { id: 'dailies_6', title: 'Выполни все ежедневные задания за день', icon: '📋', xp: 1000, target: 6, mode: 'max' },
  { id: 'spins_500', title: 'Прокрути 500 номеров за неделю', icon: '🎰', xp: 1000, target: 500, mode: 'sum' },
  { id: 'streak_3', title: 'Заходи в игру 3 дня подряд', icon: '🔥', xp: 1000, target: 3, mode: 'max' },
  { id: 'sell_10', title: 'Продай 10 номеров', icon: '🏷️', xp: 1000, target: 10, mode: 'sum' },
  { id: 'slots_500k', title: 'Заработай 500 000₽ на слотах', icon: '💰', xp: 1000, target: 500_000, mode: 'sum' },
];

export const ALL_QUESTS: QuestDef[] = [...DAILY_QUESTS, ...WEEKLY_QUESTS];

/** Human-readable «X из Y» per quest type: money ₽, days, minutes, counts */
export function questProgressLabel(id: string, progress: number, target: number): string {
  if (id === 'slots_200k' || id === 'sales_100k' || id === 'slots_500k')
    return `${formatMoney(progress)} из ${formatMoney(target)}`;
  if (id === 'streak_3') return `${progress} из ${target} дн. подряд`;
  if (id === 'play_30m') return `${progress} из ${target} мин`;
  if (id === 'dailies_6') return `${progress} из ${target} за день`;
  return `${progress} из ${target}`;
}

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

/** Quests shown per period: 6 daily / 3 weekly, rotated deterministically —
 *  every player sees the SAME set on a given day/week, days differ */
export const DAILY_ACTIVE_COUNT = 6;
export const WEEKLY_ACTIVE_COUNT = 3;

/** Ids always active (rotation anchors): login is the base daily,
 *  dailies_6 refers to the daily set so it must exist every week */
const ROTATION_ANCHORS: Record<'daily' | 'weekly', string[]> = {
  daily: ['login'],
  weekly: ['dailies_6'],
};

function seededShuffle(len: number, key: string): number[] {
  let seed = 2166136261;
  for (let i = 0; i < key.length; i++) {
    seed ^= key.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  const idx = Array.from({ length: len }, (_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [idx[i], idx[j]] = [idx[j]!, idx[i]!];
  }
  return idx;
}

/** The quest pool active for a period: anchors guaranteed, the rest filled
 *  deterministically in shuffled order */
export function activeQuestsFor(scope: 'daily' | 'weekly', periodKey: string): QuestDef[] {
  const pool = scope === 'daily' ? DAILY_QUESTS : WEEKLY_QUESTS;
  const count = scope === 'daily' ? DAILY_ACTIVE_COUNT : WEEKLY_ACTIVE_COUNT;
  const anchors = new Set(ROTATION_ANCHORS[scope]);
  const picked = new Set<string>();
  for (const q of pool) {
    if (anchors.has(q.id)) picked.add(q.id);
  }
  for (const i of seededShuffle(pool.length, periodKey)) {
    if (picked.size >= count) break;
    picked.add(pool[i]!.id);
  }
  return pool.filter((q) => picked.has(q.id));
}
