import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { UserRow } from './db/index.js';

// Whole file runs on an in-memory DB: must be set before the db module loads
process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const { touchLastSeen } = await import('./presence.js');
const {
  checkStuckCaptcha,
  dismissCaptchaFlag,
  forceCaptcha,
  issueCaptcha,
  isCaptchaRequired,
  listCaptchaFlags,
  solveCaptcha,
} = await import('./captcha.js');
const { spin } = await import('./game.js');

let tgId = 13000;
const now = Date.now();
const MIN = 60_000;

function newUser(tutorialDone = 1): UserRow {
  tgId += 1;
  const id = Number(
    db
      .prepare(
        'INSERT INTO users (tg_id, username, balance, last_collect_at, created_at, tutorial_done, captcha_solved_at) VALUES (?, NULL, 50000, ?, ?, ?, NULL)',
      )
      .run(tgId, now, now, tutorialDone).lastInsertRowid,
  );
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
}

function setSolved(user: UserRow, solvedAt: number | null): void {
  db.prepare('UPDATE users SET captcha_solved_at = ? WHERE id = ?').run(solvedAt, user.id);
  user.captcha_solved_at = solvedAt;
}

test('captcha is required strictly every 100 spins, and only after the tutorial', () => {
  const fresh = newUser(0);
  assert.equal(isCaptchaRequired(fresh), false, 'the tutorial must never fight the captcha');

  const user = newUser(1);
  assert.equal(isCaptchaRequired(user), true, 'never solved → the next spin needs the captcha');

  setSolved(user, now);
  assert.equal(isCaptchaRequired(user), false);

  // time alone never triggers the captcha anymore — only the spin counter does
  setSolved(user, now - 25 * 3_600_000);
  assert.equal(isCaptchaRequired(user), false, 'hours passing do not re-arm the gate');

  user.spins_since_captcha = 100;
  assert.equal(isCaptchaRequired(user), true, '100 spins since the last captcha → gate');
});

test('issue returns a challenge; a re-issue returns the same one (the stuck window is preserved)', () => {
  const user = newUser(1);

  const first = issueCaptcha(user);
  assert.equal(first.required, true);
  if (!first.required) return;
  assert.equal(first.text.length, 5);
  assert.match(first.text, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/);

  const again = issueCaptcha(user);
  assert.equal(again.required, true);
  if (!again.required) return;
  assert.equal(again.token, first.token, 're-opening the window keeps the same challenge');
  assert.equal(again.text, first.text);
});

test('solve: a wrong answer hands out a different text within the same window', () => {
  const user = newUser(1);
  const first = issueCaptcha(user);
  assert.equal(first.required, true);
  if (!first.required) return;

  const failed = solveCaptcha(user, first.token, 'XXXXX');
  assert.equal(failed.ok, false);
  if (failed.ok) return;
  assert.notEqual(failed.token, first.token);
  assert.match(failed.text, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/);

  // the challenge still exists (the window stays open)
  const still = issueCaptcha(user);
  assert.equal(still.required, true);
  if (!still.required) return;
  assert.equal(still.token, failed.token);
});

test('solve: the correct answer in any case clears the challenge and unlocks the spins', () => {
  const user = newUser(1);
  const issued = issueCaptcha(user);
  assert.equal(issued.required, true);
  if (!issued.required) return;

  const solved = solveCaptcha(user, issued.token, issued.text.toLowerCase());
  assert.equal(solved.ok, true);

  const row = db.prepare('SELECT 1 FROM captcha_challenges WHERE user_id = ?').get(user.id);
  assert.equal(row, undefined);
  const solvedAt = (db.prepare('SELECT captcha_solved_at FROM users WHERE id = ?').get(user.id) as { captcha_solved_at: number }).captcha_solved_at;
  assert.ok(Math.abs(solvedAt - Date.now()) < 5000);
  assert.equal(isCaptchaRequired(user), false);
});

test('a player ONLINE on the captcha window for 5+ minutes is flagged once; offline is not', () => {
  const user = newUser(1);
  const issued = issueCaptcha(user);
  assert.equal(issued.required, true);
  if (!issued.required) return;

  // nobody touched the window for 6 minutes — and the player is OFFLINE:
  // last_seen long ago → NOT flagged
  db.prepare('UPDATE captcha_challenges SET issued_at = ? WHERE user_id = ?').run(Date.now() - 6 * MIN, user.id);
  db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(Date.now() - 10 * MIN, user.id);
  checkStuckCaptcha();
  assert.equal(listCaptchaFlags().length, 0, 'an offline player must not be flagged');

  // the player comes online (recent API activity) → the same stale window is flagged
  touchLastSeen(user.id);
  checkStuckCaptcha();

  const flags = listCaptchaFlags();
  assert.equal(flags.length, 1);
  assert.equal(flags[0]?.userId, user.id);
  assert.ok((flags[0]?.minutes ?? 0) >= 5);

  // the same challenge is not flagged twice…
  checkStuckCaptcha();
  assert.equal(listCaptchaFlags().length, 1);

  // …and the admin can dismiss it
  dismissCaptchaFlag(flags[0]!.id);
  assert.equal(listCaptchaFlags().length, 0);
});

test('spin refuses while the captcha is due and passes after solving', () => {
  const user = newUser(1);
  const refused = spin(user, 1);
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.equal(refused.captchaRequired, true);

  const issued = issueCaptcha(user);
  assert.equal(issued.required, true);
  if (!issued.required) return;
  const solved = solveCaptcha(user, issued.token, issued.text);
  assert.equal(solved.ok, true);

  const ok = spin(user, 1);
  assert.equal(ok.ok, true);
});

test('forceCaptcha makes the very next spin require the captcha', () => {
  const user = newUser(1);
  setSolved(user, now); // the spin counter is fresh
  assert.equal(isCaptchaRequired(user), false);

  assert.equal(forceCaptcha(999_999).ok, false, 'unknown player');
  assert.deepEqual(forceCaptcha(user.id), { ok: true });

  const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow;
  assert.equal(fresh.captcha_solved_at, null, 'the counter resets');
  assert.equal(isCaptchaRequired(fresh), true);

  // an outstanding challenge is wiped, so a fresh window starts clean
  issueCaptcha(fresh);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM captcha_challenges WHERE user_id = ?').get(user.id) as { c: number }).c, 1);
  assert.deepEqual(forceCaptcha(user.id), { ok: true });
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM captcha_challenges WHERE user_id = ?').get(user.id) as { c: number }).c, 0);
});

test('every 100 spins (any mode) require a captcha; solving resets the counter', async () => {
  const user = newUser(1);
  setSolved(user, now); // the counter is fresh — only the spin counter gates here
  db.prepare('UPDATE users SET spins_since_captcha = 99 WHERE id = ?').run(user.id);
  user.spins_since_captcha = 99;

  // the 100th spin itself still goes through…
  const ok100 = spin(user, 1);
  assert.equal(ok100.ok, true);
  assert.equal(user.spins_since_captcha, 100);

  // …and the next one is gated
  const gated = spin(user, 1);
  assert.equal(gated.ok, false);
  if (!gated.ok) {
    assert.equal(gated.captchaRequired, true);
    assert.match(gated.error, /проверку/);
  }

  // solving the captcha clears the counter — the next gate is 100 spins away
  const issued = issueCaptcha(user);
  assert.equal(issued.required, true);
  if (!issued.required) return;
  assert.equal(solveCaptcha(user, issued.token, issued.text).ok, true);
  assert.equal(user.spins_since_captcha, 0);

  // unwind the 10 s cooldown armed by the earlier successful spin
  user.last_spin_at = now - 11_000;
  const okAgain = spin(user, 1);
  assert.equal(okAgain.ok, true);
});

test('the spin counter is shared across modes', async () => {
  const { seasonStore } = await import('./season.js');
  const user = newUser(1);
  setSolved(user, now); // the counter is fresh — only the spin counter gates here
  const seasonId = Number(
    db
      .prepare(`INSERT INTO seasons (name, status, duration_days, starts_at, ends_at, created_at) VALUES (?, 'active', 7, ?, ?, ?)`)
      .run('Розыгрыш C', now, now + 7 * 86_400_000, now).lastInsertRowid,
  );
  db.prepare(
    `INSERT INTO season_users (season_id, user_id, balance, last_collect_at, balance_updated_at, created_at)
     VALUES (?, ?, 25000, ?, ?, ?)`,
  ).run(seasonId, user.id, now, now, now);

  const ok = spin(user, 1, seasonStore(seasonId));
  assert.equal(ok.ok, true, 'a season spin counts too');
  assert.equal(user.spins_since_captcha, 1);
});
