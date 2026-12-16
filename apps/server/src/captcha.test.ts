import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { UserRow } from './db/index.js';

// Whole file runs on an in-memory DB: must be set before the db module loads
process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const { CAPTCHA_INTERVAL_MS } = await import('@burnomer/shared');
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

test('captcha is required once an hour, and only after the tutorial', () => {
  const fresh = newUser(0);
  assert.equal(isCaptchaRequired(fresh), false, 'the tutorial must never fight the captcha');

  const user = newUser(1);
  assert.equal(isCaptchaRequired(user), true, 'never solved → the next spin needs the captcha');

  setSolved(user, now);
  assert.equal(isCaptchaRequired(user), false);

  setSolved(user, now - CAPTCHA_INTERVAL_MS - MIN);
  assert.equal(isCaptchaRequired(user), true, 'an hour has passed');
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

test('solve: the correct answer in any case clears the challenge and unlocks the hour', () => {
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

test('a player stuck on the captcha window for 5+ minutes is flagged once', () => {
  const user = newUser(1);
  const issued = issueCaptcha(user);
  assert.equal(issued.required, true);
  if (!issued.required) return;

  // nobody touched the window for 6 minutes
  db.prepare('UPDATE captcha_challenges SET issued_at = ? WHERE user_id = ?').run(Date.now() - 6 * MIN, user.id);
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
  setSolved(user, now); // an hour has not passed yet
  assert.equal(isCaptchaRequired(user), false);

  assert.equal(forceCaptcha(999_999).ok, false, 'unknown player');
  assert.deepEqual(forceCaptcha(user.id), { ok: true });

  const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow;
  assert.equal(fresh.captcha_solved_at, null, 'the hour resets');
  assert.equal(isCaptchaRequired(fresh), true);

  // an outstanding challenge is wiped, so a fresh window starts clean
  issueCaptcha(fresh);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM captcha_challenges WHERE user_id = ?').get(user.id) as { c: number }).c, 1);
  assert.deepEqual(forceCaptcha(user.id), { ok: true });
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM captcha_challenges WHERE user_id = ?').get(user.id) as { c: number }).c, 0);
});
