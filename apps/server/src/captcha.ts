/** Anti-autoclicker captcha. Strictly every 100 spins (any mode, without
 *  leaving the game) the next spin requires typing the text from a plate.
 *  The challenge lives server-side; a failed attempt hands out a different
 *  text within the same window. A player hanging on the window for 5+ minutes
 *  is flagged for the admin «Подозрительные» list (no DMs — the owner checks
 *  the section themselves) */
import { randomBytes } from 'node:crypto';
import {
  CAPTCHA_EVERY_SPINS,
  CAPTCHA_STUCK_MS,
  generateCaptchaText,
  normalizeCaptchaAnswer,
  type CaptchaFlagInfo,
} from '@burnomer/shared';
import { db, type UserRow } from './db/index.js';

/** Онлайном считаем активность за последние 30 секунд (как в админ-счётчике) */
const ONLINE_WINDOW_MS = 30_000;

interface ChallengeRow {
  user_id: number;
  token: string;
  answer: string;
  text: string;
  issued_at: number;
  flagged: number;
}

export function isCaptchaRequired(user: UserRow): boolean {
  // a player who has not finished the tutorial never meets the captcha
  if (user.tutorial_done !== 1) return false;
  // never solved (first captcha / admin forced one)…
  if (user.captcha_solved_at === null) return true;
  // …or strictly 100 spins (any mode) since the last captcha
  return user.spins_since_captcha >= CAPTCHA_EVERY_SPINS;
}

function newToken(): string {
  return randomBytes(12).toString('hex');
}

/** Open the window (or keep the already open challenge): a re-issue must not
 *  reset the stuck timer, so an existing row is always returned as is */
export function issueCaptcha(user: UserRow): { required: false } | { required: true; token: string; text: string } {
  if (!isCaptchaRequired(user)) return { required: false };
  const existing = db.prepare('SELECT * FROM captcha_challenges WHERE user_id = ?').get(user.id) as ChallengeRow | undefined;
  if (existing) return { required: true, token: existing.token, text: existing.text };
  const text = generateCaptchaText();
  db
    .prepare('INSERT INTO captcha_challenges (user_id, token, answer, text, issued_at, flagged) VALUES (?, ?, ?, ?, ?, 0)')
    .run(user.id, newToken(), normalizeCaptchaAnswer(text), text, Date.now());
  const row = db.prepare('SELECT * FROM captcha_challenges WHERE user_id = ?').get(user.id) as ChallengeRow;
  return { required: true, token: row.token, text: row.text };
}

export function solveCaptcha(user: UserRow, token: string, answer: string): { ok: true } | { ok: false; token: string; text: string } {
  const row = db.prepare('SELECT * FROM captcha_challenges WHERE user_id = ?').get(user.id) as ChallengeRow | undefined;
  if (!row) return { ok: true }; // nothing outstanding — the window is already passed
  // a stale modal shows the current challenge
  if (row.token !== token) return { ok: false, token: row.token, text: row.text };
  if (normalizeCaptchaAnswer(answer) !== row.answer) {
    // failed attempt: same window (issued_at untouched), different text
    const text = generateCaptchaText();
    db.prepare('UPDATE captcha_challenges SET token = ?, answer = ?, text = ? WHERE user_id = ?').run(
      newToken(),
      normalizeCaptchaAnswer(text),
      text,
      user.id,
    );
    const fresh = db.prepare('SELECT * FROM captcha_challenges WHERE user_id = ?').get(user.id) as ChallengeRow;
    return { ok: false, token: fresh.token, text: fresh.text };
  }
  db.prepare('DELETE FROM captcha_challenges WHERE user_id = ?').run(user.id);
  const now = Date.now();
  // solving resets the spin counter — the next captcha is 100 spins away
  db.prepare('UPDATE users SET captcha_solved_at = ?, spins_since_captcha = 0 WHERE id = ?').run(now, user.id);
  // keep the caller's row in sync (spin() does the same with the balance)
  user.captcha_solved_at = now;
  user.spins_since_captcha = 0;
  return { ok: true };
}

/** Flag everyone who is ONLINE RIGHT NOW and hanging on the captcha window
 *  for 5+ minutes (once per challenge, at most one unresolved flag per user
 *  per 15 minutes). Offline players are never flagged: autoclickers keep
 *  hammering the spin API (every request touches last_seen_at), a human who
 *  just walked away goes offline and drops out of the list */
export function checkStuckCaptcha(): void {
  const now = Date.now();
  const rows = db
    .prepare(
      `SELECT c.* FROM captcha_challenges c JOIN users u ON u.id = c.user_id
       WHERE c.flagged = 0 AND c.issued_at <= ? AND u.last_seen_at IS NOT NULL AND u.last_seen_at > ?`,
    )
    .all(now - CAPTCHA_STUCK_MS, now - ONLINE_WINDOW_MS) as ChallengeRow[];
  for (const row of rows) {
    db.prepare('UPDATE captcha_challenges SET flagged = 1 WHERE user_id = ?').run(row.user_id);
    const recent = db
      .prepare('SELECT 1 FROM captcha_flags WHERE user_id = ? AND created_at > ?')
      .get(row.user_id, now - 15 * 60_000);
    if (recent) continue;
    const minutes = Math.max(1, Math.round((now - row.issued_at) / 60_000));
    db.prepare('INSERT INTO captcha_flags (user_id, minutes, created_at, resolved) VALUES (?, ?, ?, 0)').run(
      row.user_id,
      minutes,
      now,
    );
  }
}

export function listCaptchaFlags(): CaptchaFlagInfo[] {
  const rows = db
    .prepare(
      `SELECT f.id, f.user_id, f.minutes, f.created_at, u.username
       FROM captcha_flags f JOIN users u ON u.id = f.user_id
       WHERE f.resolved = 0 ORDER BY f.created_at DESC, f.id DESC LIMIT 50`,
    )
    .all() as Array<{ id: number; user_id: number; minutes: number; created_at: number; username: string | null }>;
  return rows.map((r) => ({ id: r.id, userId: r.user_id, username: r.username, minutes: r.minutes, createdAt: r.created_at }));
}

export function dismissCaptchaFlag(id: number): { ok: true } | { ok: false; error: string } {
  const res = db.prepare('UPDATE captcha_flags SET resolved = 1 WHERE id = ? AND resolved = 0').run(id);
  return res.changes > 0 ? { ok: true } : { ok: false, error: 'Флаг не найден' };
}

/** Admin action: the player's very next spin needs the captcha (one spin),
 *  even if the 100-spin counter has not reached the limit yet. After solving
 *  it the regular cycle restarts: 100 more spins before the next gate */
export function forceCaptcha(userId: number): { ok: true } | { ok: false; error: string } {
  const exists = db.prepare('SELECT 1 FROM users WHERE id = ?').get(userId);
  if (!exists) return { ok: false, error: 'Игрок не найден' };
  const tx = db.transaction(() => {
    // an outstanding challenge is wiped so a fresh window starts clean
    db.prepare('DELETE FROM captcha_challenges WHERE user_id = ?').run(userId);
    db.prepare('UPDATE users SET captcha_solved_at = NULL WHERE id = ?').run(userId);
  });
  tx();
  return { ok: true };
}

let captchaSchedulerStarted = false;

export function startCaptchaScheduler(): void {
  if (captchaSchedulerStarted) return;
  captchaSchedulerStarted = true;
  const tick = () => {
    try {
      checkStuckCaptcha();
    } catch (e) {
      console.error('[captcha] stuck check failed:', e instanceof Error ? e.message : e);
    }
  };
  setInterval(tick, 30_000).unref();
  console.log('[captcha] scheduler started');
}
