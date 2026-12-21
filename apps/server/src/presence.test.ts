import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { UserRow } from './db/index.js';

// Whole file runs on an in-memory DB: must be set before the db module loads
process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const { avgSessionSeconds, countOnline, resetPresenceState, sessionsCount, touchLastSeen } = await import(
  './presence.js'
);
const { adminStats } = await import('./promo.js');

let tgId = 15000;
const now = Date.now();

function newUser(): UserRow {
  tgId += 1;
  const id = Number(
    db
      .prepare('INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, NULL, 50000, ?, ?)')
      .run(tgId, now, now).lastInsertRowid,
  );
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
}

function lastSeenOf(userId: number): number | null {
  return (db.prepare('SELECT last_seen_at AS v FROM users WHERE id = ?').get(userId) as { v: number | null }).v;
}

test('touchLastSeen marks a player online; rewrites are throttled to one per 30 s', () => {
  const user = newUser();
  // 10 minutes ago — outside the 30-second online window of the later tests
  const t0 = now - 600_000;

  touchLastSeen(user.id, t0);
  touchLastSeen(user.id, t0 + 10_000); // within the throttle window → skipped
  assert.equal(lastSeenOf(user.id), t0, 'a throttled touch must not write');

  touchLastSeen(user.id, t0 + 31_000); // past the throttle → written
  assert.equal(lastSeenOf(user.id), t0 + 31_000);
});

test('countOnline counts only the players active within the window', () => {
  const a = newUser();
  const b = newUser();
  const c = newUser();

  touchLastSeen(a.id, now);
  touchLastSeen(b.id, now);
  touchLastSeen(c.id, now - 10 * 60_000); // stale

  assert.equal(countOnline(5 * 60_000, now), 2);
  // the 15-minute window also catches test 1's player (touched ~9.5 min ago) and the stale one
  assert.equal(countOnline(15 * 60_000, now), 4);
  assert.equal(countOnline(60_000, now + 60_000), 0);
});

test('adminStats reports the online count', () => {
  const stats = adminStats();
  // players touched at `now` a moment ago are within the 30-second window
  assert.equal(stats.online, 2);
});

test('a long silence closes the session and adminStats averages it', () => {
  resetPresenceState();
  db.prepare('DELETE FROM user_sessions').run();
  const user = newUser();
  const t0 = now + 10 * 60_000;

  // active for 5 minutes (touches every ~2 min), then silent for 20 minutes
  touchLastSeen(user.id, t0);
  touchLastSeen(user.id, t0 + 2 * 60_000);
  touchLastSeen(user.id, t0 + 5 * 60_000);
  // the 20-minute gap = the player exited at their last activity (t0 + 5 min)
  touchLastSeen(user.id, t0 + 25 * 60_000);
  // the new visit opens a fresh session — its closure comes later
  assert.equal(sessionsCount(), 1);

  const row = db.prepare('SELECT duration_seconds FROM user_sessions WHERE user_id = ?').get(user.id) as {
    duration_seconds: number;
  };
  assert.equal(row.duration_seconds, 300, 'session = first activity → last activity');
  assert.equal(avgSessionSeconds(), 300);

  const stats = adminStats();
  assert.equal(stats.sessionsCount, 1);
  assert.equal(stats.avgSessionSeconds, 300);
});

test('sessions under a minute of tracked activity are not recorded', () => {
  resetPresenceState();
  db.prepare('DELETE FROM user_sessions').run();
  const user = newUser();
  const t0 = now + 60 * 60_000;
  touchLastSeen(user.id, t0);
  touchLastSeen(user.id, t0 + 30 * 60_000); // one touch, then gone — nothing measurable
  assert.equal(sessionsCount(), 0);
  assert.equal(avgSessionSeconds(), 0);
});
