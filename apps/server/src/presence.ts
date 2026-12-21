/** Player presence for the admin «online» counter: every authenticated API
 *  request touches last_seen_at (throttled), online = activity within the
 *  last 30 seconds.
 *  Sessions: continuous activity with gaps under 15 minutes. A longer gap
 *  closes the session (the player "exited" at their last activity) and the
 *  duration lands in user_sessions — the admin panel averages it */
import { db } from './db/index.js';

const TOUCH_THROTTLE_MS = 30_000;
/** activity silence longer than this = the player exited the game */
const SESSION_GAP_MS = 15 * 60_000;
const lastTouch = new Map<number, number>();
const sessionStart = new Map<number, number>();

function closeSession(userId: number, lastActivity: number): void {
  const started = sessionStart.get(userId) ?? lastActivity;
  sessionStart.delete(userId);
  const duration = Math.round((lastActivity - started) / 1000);
  if (duration <= 0) return;
  db.prepare('INSERT INTO user_sessions (user_id, started_at, ended_at, duration_seconds) VALUES (?, ?, ?, ?)').run(
    userId,
    started,
    lastActivity,
    duration,
  );
}

/** Record activity for a player (at most one write per 30 s per player) */
export function touchLastSeen(userId: number, now: number = Date.now()): void {
  const prev = lastTouch.get(userId);
  // session bookkeeping runs on every call — the throttle only guards the write
  if (prev !== undefined && now - prev > SESSION_GAP_MS) {
    // a long silence: the previous session ended at the player's last activity
    closeSession(userId, prev);
    sessionStart.set(userId, now);
  } else if (!sessionStart.has(userId)) {
    sessionStart.set(userId, prev ?? now);
  }
  if (now - (prev ?? 0) < TOUCH_THROTTLE_MS) return;
  lastTouch.set(userId, now);
  db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(now, userId);
}

/** Players with activity within the last `windowMs`.
 *  The default window matches the touch throttle: a player making requests
 *  at least every 30 s stays continuously online */
export function countOnline(windowMs = TOUCH_THROTTLE_MS, now: number = Date.now()): number {
  return (
    db
      .prepare('SELECT COUNT(*) AS c FROM users WHERE last_seen_at IS NOT NULL AND last_seen_at > ?')
      .get(now - windowMs) as { c: number }
  ).c;
}

/** Average length of finished sessions, in seconds. 0 = nothing measured yet */
export function avgSessionSeconds(): number {
  return Math.round(
    (db.prepare('SELECT AVG(duration_seconds) AS c FROM user_sessions').get() as { c: number | null }).c ?? 0,
  );
}

/** How many finished sessions have been measured so far */
export function sessionsCount(): number {
  return (db.prepare('SELECT COUNT(*) AS c FROM user_sessions').get() as { c: number }).c;
}

/** Test hook: forget in-memory session state */
export function resetPresenceState(): void {
  lastTouch.clear();
  sessionStart.clear();
}
