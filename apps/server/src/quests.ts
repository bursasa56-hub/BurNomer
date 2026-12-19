/** Battle pass quests: daily (reset 00:00 local) and weekly (reset Monday).
 *  Progress lives in quest_progress keyed by period. Completing a quest marks
 *  it claimable — the player taps «Забрать» and only THEN receives the XP */
import { DAILY_QUESTS, WEEKLY_QUESTS, activeQuestsFor, questPeriodKey, type QuestDef } from '@burnomer/shared';
import { db, type UserRow } from './db/index.js';
import { getActivePass } from './pass.js';

function defOf(questId: string): { def: QuestDef; scope: 'daily' | 'weekly' } | null {
  const daily = DAILY_QUESTS.find((q) => q.id === questId);
  if (daily) return { def: daily, scope: 'daily' };
  const weekly = WEEKLY_QUESTS.find((q) => q.id === questId);
  if (weekly) return { def: weekly, scope: 'weekly' };
  return null;
}

function periodKeyOf(scope: 'daily' | 'weekly'): string {
  return questPeriodKey(scope, new Date());
}

/** Only quests from the current period's rotation can progress / pay XP */
function isActiveNow(def: QuestDef, scope: 'daily' | 'weekly'): boolean {
  return activeQuestsFor(scope, periodKeyOf(scope)).some((q) => q.id === def.id);
}

/** Server-initiated toast queue: delivered to the player by the next /api/state
 *  (pass start etc.) */
const pendingToasts = new Map<number, string[]>();

export function pushToastTo(userId: number, message: string): void {
  const list = pendingToasts.get(userId) ?? [];
  list.push(message);
  pendingToasts.set(userId, list);
}

/** Toast for EVERY player (new pass launched) */
export function pushToastToAll(message: string): void {
  for (const row of db.prepare('SELECT id FROM users').all() as Array<{ id: number }>) {
    pushToastTo(row.id, message);
  }
}

/** Pop one pending toast (getState) — null when the queue is empty */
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
 *  Completion marks the quest claimable; XP is paid by claimQuest() */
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

/** Player claims the XP of a completed quest. Pays exactly once */
export function claimQuest(
  userId: number,
  questId: string,
): { ok: true; xp: number } | { ok: false; error: string } {
  const found = defOf(questId);
  if (!found) return { ok: false, error: 'Задание не найдено' };
  if (!getActivePass()) return { ok: false, error: 'Пасс не активен' };
  if (!isActiveNow(found.def, found.scope)) return { ok: false, error: 'Задание недоступно' };
  const key = periodKeyOf(found.scope);
  const tx = db.transaction((): { ok: true; xp: number } | { ok: false; error: string } => {
    const row = db
      .prepare('SELECT progress, completed_at, claimed_at FROM quest_progress WHERE user_id = ? AND period_key = ? AND quest_id = ?')
      .get(userId, key, questId) as { progress: number; completed_at: number | null; claimed_at: number | null } | undefined;
    if (!row || row.completed_at == null) return { ok: false, error: 'Задание ещё не выполнено' };
    if (row.claimed_at != null) return { ok: false, error: 'Награда уже забрана' };
    db.prepare('UPDATE quest_progress SET claimed_at = ? WHERE user_id = ? AND period_key = ? AND quest_id = ?').run(
      Date.now(),
      userId,
      key,
      questId,
    );
    addPassXp(userId, found.def.xp);
    return { ok: true, xp: found.def.xp };
  });
  return tx();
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
  daily: Array<{ id: string; title: string; icon: string; xp: number; target: number; progress: number; completed: boolean; claimed: boolean }>;
  weekly: Array<{ id: string; title: string; icon: string; xp: number; target: number; progress: number; completed: boolean; claimed: boolean }>;
} {
  const load = (scope: 'daily' | 'weekly') => {
    const key = periodKeyOf(scope);
    const rows = db
      .prepare('SELECT quest_id, progress, completed_at, claimed_at FROM quest_progress WHERE user_id = ? AND period_key = ?')
      .all(userId, key) as Array<{ quest_id: string; progress: number; completed_at: number | null; claimed_at: number | null }>;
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
      claimed: map.get(d.id)?.claimed_at != null,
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
