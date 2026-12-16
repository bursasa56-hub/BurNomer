/** Player presence for the admin «online» counter: every authenticated API
 *  request touches last_seen_at (throttled), online = activity within the
 *  last 5 minutes */
import { db } from './db/index.js';

const TOUCH_THROTTLE_MS = 30_000;
const lastTouch = new Map<number, number>();

/** Record activity for a player (at most one write per 30 s per player) */
export function touchLastSeen(userId: number, now: number = Date.now()): void {
  if (now - (lastTouch.get(userId) ?? 0) < TOUCH_THROTTLE_MS) return;
  lastTouch.set(userId, now);
  db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(now, userId);
}

/** Players with activity within the last `windowMs` */
export function countOnline(windowMs = 300_000, now: number = Date.now()): number {
  return (
    db
      .prepare('SELECT COUNT(*) AS c FROM users WHERE last_seen_at IS NOT NULL AND last_seen_at > ?')
      .get(now - windowMs) as { c: number }
  ).c;
}
