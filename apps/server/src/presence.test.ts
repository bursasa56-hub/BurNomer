import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { UserRow } from './db/index.js';

// Whole file runs on an in-memory DB: must be set before the db module loads
process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const { countOnline, touchLastSeen } = await import('./presence.js');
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
