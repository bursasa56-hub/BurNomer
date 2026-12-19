/** Battle pass quests: daily (reset 00:00 local) and weekly (reset Monday).
 *  Progress lives in quest_progress keyed by period. Completing a quest pays
 *  XP once and queues a toast delivered by the next /api/state */
import { DAILY_QUESTS, WEEKLY_QUESTS, activeQuestsFor, questPeriodKey, type QuestDef } from '@burnomer/shared';
import { db, type UserRow } from './db/index.js';
import { getActivePass } from './pass.js';

const pendingToasts = new Map<number, string[]>();

function defOf(questId: string): { def: QuestDef; scope: 'daily' | 'weekly' } | null {
  const daily = DAILY_QUESTS.find((q) => q.id === questId);
  if (daily) return { def: daily, scope: 'daily' };
  const weekly = WEEKLY_QUESTS.find((q) => q.id === questId);
  if (weekly) return { def: weekly, scope: 'weekly' };
  return null;
}

/** Only quests from the current period's rotation pay XP / get progress */
function isActiveNow(def: QuestDef, scope: 'daily' | 'weekly'): boolean {
  return activeQuestsFor(scope, periodKeyOf(scope)).some((q) => q.id === def.id);
}

function periodKeyOf(scope: 'daily' | 'weekly'): string {
  return questPeriodKey(scope, new Date());
}

function pushToast(userId: number, message: string): void {
  const list = pendingToasts.get(userId) ?? [];
  list.push(message);
  pendingToasts.set(userId, list);
}

/** Delivered by getState — the client shows it as a toast */
export function popQuestToast(userId: number): string | null {
  const list = pendingToasts.get(userId);
  if (!list || list.length === 0) return null;
  const msg = list.shift()!;
  if (list.length === 0) pendingToasts.delete(userId);
  return msg;
}

export function addPassXp(userId: number, xp: number): void {
  db.prepare('UPDATE users SET pass_xp = pass_xp + ? WHERE id = ?').run(xp, userId);
}

function dailiesCompletedToday(userId: number): number {
  return (
    db
      .prepare('SELECT COUNT(*) AS c FROM quest_progress WHERE user_id = ? AND period_key = ? AND completed_at IS NOT NULL')
      .get(userId, periodKeyOf('daily')) as { c: number }
  ).c;
}

/** Progress update WITHOUT its own transaction — always call inside one.
 *  Returns whether the quest just completed (XP paid exactly here) */
function progressWithinTx(
  userId: number,
  def: QuestDef,
  scope: 'daily' | 'weekly',
  key: string,
  delta: number,
): boolean {
  const row = db
    .prepare('SELECT progress, completed_at FROM quest_progress WHERE user_id = ? AND period_key = ? AND quest_id = ?')
    .get(userId, key, def.id) as { progress: number; completed_at: number | null } | undefined;
  if (row?.completed_at != null) return false;
  const current = row?.progress ?? 0;
  const next = Math.min(def.target, def.mode === 'max' ? Math.max(current, delta) : current + delta);
  const completed = next >= def.target;
  db.prepare(
    `INSERT INTO quest_progress (user_id, period_key, quest_id, progress, target, completed_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, period_key, quest_id) DO UPDATE SET progress = excluded.progress, completed_at = excluded.completed_at`,
  ).run(userId, key, def.id, next, def.target, completed ? Date.now() : null);
  if (completed) {
    addPassXp(userId, def.xp);
    pushToast(userId, `Задание выполнено: +${def.xp} XP`);
  }
  return completed;
}

/** Record quest progress. delta: sum — added; max — candidate value.
 *  Quests outside today's/week's rotation are ignored */
export function trackQuest(userId: number, questId: string, delta = 1): void {
  const found = defOf(questId);
  if (!found) return;
  if (!getActivePass()) return;
  if (!isActiveNow(found.def, found.scope)) return;
  const key = periodKeyOf(found.scope);
  db.transaction(() => {
    const completed = progressWithinTx(userId, found.def, found.scope, key, delta);
    if (completed && found.scope === 'daily') {
      const dailies = WEEKLY_QUESTS.find((q) => q.id === 'dailies_6')!;
      progressWithinTx(userId, dailies, 'weekly', periodKeyOf('weekly'), dailiesCompletedToday(userId));
    }
  })();
}

/** Login + streak bookkeeping on every state fetch (main mode).
 *  yesterday → streak++, today → noop, otherwise → reset to 1 */
export function ensureDailyLogin(user: UserRow): void {
  const now = new Date();
  const today = questPeriodKey('daily', now).slice(2);
  if (user.last_active_date === today) return;
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  const yesterday = questPeriodKey('daily', y).slice(2);
  const nextStreak = user.last_active_date === yesterday ? (user.streak_days ?? 0) + 1 : 1;
  db.prepare('UPDATE users SET streak_days = ?, last_active_date = ? WHERE id = ?').run(nextStreak, today, user.id);
  user.streak_days = nextStreak;
  user.last_active_date = today;
  trackQuest(user.id, 'login', 1);
  trackQuest(user.id, 'streak_3', nextStreak);
}

export function questStates(userId: number): {
  daily: Array<{ id: string; title: string; icon: string; xp: number; target: number; progress: number; completed: boolean }>;
  weekly: Array<{ id: string; title: string; icon: string; xp: number; target: number; progress: number; completed: boolean }>;
} {
  const load = (scope: 'daily' | 'weekly') => {
    const key = periodKeyOf(scope);
    const rows = db
      .prepare('SELECT quest_id, progress, completed_at FROM quest_progress WHERE user_id = ? AND period_key = ?')
      .all(userId, key) as Array<{ quest_id: string; progress: number; completed_at: number | null }>;
    const map = new Map(rows.map((r) => [r.quest_id, r]));
    const defs = activeQuestsFor(scope, key);
    return defs.map((d) => ({
      id: d.id,
      title: d.title,
      icon: d.icon,
      xp: d.xp,
      target: d.target,
      progress: Math.min(d.target, map.get(d.id)?.progress ?? 0),
      completed: map.get(d.id)?.completed_at != null,
    }));
  };
  return { daily: load('daily'), weekly: load('weekly') };
}

/** 30-min playtime quest: the mini app pings once a minute; the server
 *  throttles to ≥50 s so spam cannot accelerate the counter */
const lastPlayPing = new Map<number, number>();

export function recordPlayMinute(userId: number): void {
  const now = Date.now();
  if (now - (lastPlayPing.get(userId) ?? 0) < 50_000) return;
  lastPlayPing.set(userId, now);
  trackQuest(userId, 'play_30m', 1);
}
