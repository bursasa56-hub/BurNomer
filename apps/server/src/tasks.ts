/** Subscription tasks (channel + chat): the reward is credited once Telegram
 *  confirms the player is in the chat. Requires the bot to be an admin of the
 *  channel and a member of the chat (getChatMember needs it) */
import {
  SOCIAL_TASKS,
  isSubscriber,
  type SocialTaskCheckResult,
  type SocialTaskState,
} from '@burnomer/shared';
import { db, type UserRow } from './db/index.js';
import { getBot } from './notify.js';

/** Minimum pause between two Telegram checks of the same task by the same player */
const CHECK_THROTTLE_MS = 2000;
const lastCheckAt = new Map<string, number>();

export function getTaskStates(userId: number): SocialTaskState[] {
  const done = new Map(
    (
      db.prepare('SELECT task_id, completed_at FROM task_rewards WHERE user_id = ?').all(userId) as Array<{
        task_id: string;
        completed_at: number;
      }>
    ).map((r) => [r.task_id, r.completed_at]),
  );
  return SOCIAL_TASKS.map((t) => ({ id: t.id, completed: done.has(t.id), completedAt: done.get(t.id) ?? null }));
}

/** Credit the task reward. Idempotent: a completed task never pays again */
export function completeTask(
  userId: number,
  taskId: string,
): { ok: true; already: boolean; reward: number; balance: number } | { ok: false; error: string } {
  const task = SOCIAL_TASKS.find((t) => t.id === taskId);
  if (!task) return { ok: false, error: 'Задание не найдено' };
  const tx = db.transaction((): { already: boolean; reward: number } => {
    const inserted = db
      .prepare('INSERT OR IGNORE INTO task_rewards (user_id, task_id, completed_at) VALUES (?, ?, ?)')
      .run(userId, task.id, Date.now());
    if (inserted.changes === 0) return { already: true, reward: 0 };
    db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(task.reward, userId);
    return { already: false, reward: task.reward };
  });
  const res = tx();
  const balance = (db.prepare('SELECT balance FROM users WHERE id = ?').get(userId) as { balance: number }).balance;
  return { ok: true, ...res, balance };
}

/** Ask Telegram whether the player is in the task chat. Auto-checks verify
 *  only — the reward is claimed exclusively by the manual «Проверить» press */
export async function checkSocialTask(
  user: UserRow,
  rawTaskId: string,
  manual = true,
): Promise<SocialTaskCheckResult | { ok: false; error: string }> {
  const task = SOCIAL_TASKS.find((t) => t.id === rawTaskId);
  if (!task) return { ok: false, error: 'Задание не найдено' };
  // a completed task is done for good — no Telegram call, no throttle
  if (db.prepare('SELECT 1 FROM task_rewards WHERE user_id = ? AND task_id = ?').get(user.id, task.id)) {
    return { completed: true, reward: null, balance: user.balance };
  }

  const now = Date.now();
  if (manual) {
    const throttleKey = `${user.id}:${task.id}`;
    if (now - (lastCheckAt.get(throttleKey) ?? 0) < CHECK_THROTTLE_MS) {
      return { ok: false, error: 'Подождите пару секунд и проверьте ещё раз' };
    }
    lastCheckAt.set(throttleKey, now);
  }

  const bot = getBot();
  if (!bot) return { ok: false, error: 'Проверка подписки сейчас недоступна' };

  let member;
  try {
    member = await bot.api.getChatMember(task.chat, user.tg_id);
  } catch {
    return { ok: false, error: 'Не удалось проверить подписку — попробуйте позже' };
  }
  if (!isSubscriber(member)) return { completed: false, subscribed: false, reward: null, balance: user.balance };
  // subscribed + auto → verify only, no payout
  if (!manual) return { completed: false, subscribed: true, reward: null, balance: user.balance };

  const res = completeTask(user.id, task.id);
  if (!res.ok) return { ok: false, error: res.error };
  user.balance = res.balance;
  return { completed: true, reward: res.reward > 0 ? res.reward : null, balance: res.balance };
}
