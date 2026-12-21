import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import type { UserRow } from './db/index.js';

// Whole file runs on an in-memory DB: must be set before the db module loads.
// Tests share that DB and run in the order written (each builds on the previous state)
process.env.DB_PATH = ':memory:';

  const { db } = await import('./db/index.js');
const {
  SEASON_START_BALANCE,
  adminSeasonState,
  clearSeasonHistory,
  deleteSeasonHistory,
  getSeasonState,
  nftAnchor,
  resetSeasonUser,
  seasonHistory,
  seasonTimeLeftText,
  raffleDetailsText,
  setSeasonPrizes,
  startSeason,
} = await import('./season.js');

const now = Date.now();
const DAY = 86_400_000;
const HOUR = 3_600_000;

test('seasonTimeLeftText formats the remaining raffle time', () => {
  assert.equal(seasonTimeLeftText(now + 3 * DAY + 2 * HOUR, now), '3 дн 2 ч');
  assert.equal(seasonTimeLeftText(now + 5 * HOUR + 30 * 60_000, now), '5 ч 30 мин');
  assert.equal(seasonTimeLeftText(now + 42 * 60_000, now), '42 мин');
  assert.equal(seasonTimeLeftText(now - 5 * 60_000, now), 'итоги подводятся');
});
let userA = 0;
let userB = 0;
let finishedOne = 0;
let finishedTwo = 0;
let active = 0;
let reservedGiftId = 0;

/** Every season_* child table and the column it scopes by season */
const CHILD_TABLES: Array<[table: string, column: string]> = [
  ['seasons', 'id'],
  ['season_users', 'season_id'],
  ['season_plates', 'season_id'],
  ['season_spins', 'season_id'],
  ['season_upgrades', 'season_id'],
  ['season_items', 'season_id'],
  ['season_buffs', 'season_id'],
  ['season_winners', 'season_id'],
  ['season_flags', 'season_id'],
];

function count(table: string, column: string, id: number): number {
  return (db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE ${column} = ?`).get(id) as { c: number }).c;
}

function giftRow(giftId: string): { id: number; status: string; tier: number | null; season_id: number | null } {
  return db.prepare('SELECT id, status, tier, season_id FROM season_gifts WHERE gift_id = ?').get(giftId) as never;
}

before(() => {
  const insUser = db.prepare(
    'INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  userA = Number(insUser.run(101, 'alice', 1000, now, now).lastInsertRowid);
  userB = Number(insUser.run(102, 'bob', 2000, now, now).lastInsertRowid);

  const insSeason = db.prepare(
    `INSERT INTO seasons (name, status, duration_days, starts_at, ends_at, finished_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  finishedOne = Number(insSeason.run('Розыгрыш 1', 'finished', 7, now, now + 7 * DAY, now + 7 * DAY, now).lastInsertRowid);
  finishedTwo = Number(insSeason.run('Розыгрыш 2', 'finished', 3, now, now + 3 * DAY, now + 3 * DAY, now).lastInsertRowid);
  active = Number(insSeason.run('Розыгрыш 3', 'active', 7, now, now + 7 * DAY, null, now).lastInsertRowid);

  // finishedOne: data in every child table
  db.prepare(
    `INSERT INTO season_users (season_id, user_id, balance, last_collect_at, balance_updated_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(finishedOne, userA, 5000, now, now, now);
  db.prepare(
    `INSERT INTO season_plates (season_id, user_id, chars, region, rarity, quality, price, equipped, created_at)
     VALUES (?, ?, 'A123AA', '77', 'common', 1, 1000, 0, ?)`,
  ).run(finishedOne, userA, now);
  db.prepare(
    `INSERT INTO season_spins (season_id, user_id, chars, region, rarity, price, spent, outcome, created_at)
     VALUES (?, ?, 'A123AA', '77', 'common', 1000, 2500, 'kept', ?)`,
  ).run(finishedOne, userA, now);
  db.prepare('INSERT INTO season_upgrades (season_id, user_id, node_id) VALUES (?, ?, ?)').run(finishedOne, userA, 'speed_1');
  db.prepare('INSERT INTO season_items (season_id, user_id, item_id, qty) VALUES (?, ?, ?, 1)').run(
    finishedOne,
    userA,
    'luck_x2',
  );
  db.prepare(
    `INSERT INTO season_buffs (season_id, user_id, category, item_id, value, expires_at, started_at)
     VALUES (?, ?, 'luck', 'luck_x2', 2, NULL, ?)`,
  ).run(finishedOne, userA, now);
  db.prepare(
    `INSERT INTO season_winners (season_id, place, user_id, tg_id, username, balance, balance_updated_at)
     VALUES (?, 1, ?, 101, 'alice', 5000, ?)`,
  ).run(finishedOne, userA, now);
  db.prepare('INSERT INTO season_flags (season_id, user_id, reason, spins, created_at) VALUES (?, ?, ?, ?, ?)').run(
    finishedOne,
    userA,
    'test',
    10,
    now,
  );

  // gifts: handed out + unclaimed (nobody took 2nd place) + reserved for the NEXT raffle
  const insGift = db.prepare(
    `INSERT INTO season_gifts (gift_id, name, status, tier, season_id, sent_to_user_id, sent_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  insGift.run('gift-sent', 'Gift Sent', 'sent', 1, finishedOne, userA, now, now);
  insGift.run('gift-unclaimed', 'Gift Unclaimed', 'assigned', 2, finishedOne, null, null, now);
  reservedGiftId = Number(insGift.run('gift-reserved', 'Gift Reserved', 'assigned', 1, null, null, null, now).lastInsertRowid);

  // active season: one participant
  db.prepare(
    `INSERT INTO season_users (season_id, user_id, balance, last_collect_at, balance_updated_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(active, userB, 3000, now, now, now);
});

test('seasonHistory exposes start date and participant count', () => {
  const entry = seasonHistory().find((h) => h.id === finishedOne);
  assert.ok(entry);
  assert.equal(entry.startsAt, now);
  assert.equal(entry.participants, 1);
  assert.equal(entry.top[0]?.userId, userA);
});

test('deleteSeasonHistory refuses the active season', () => {
  const res = deleteSeasonHistory(active);
  assert.equal(res.ok, false);
  assert.equal(count('seasons', 'id', active), 1);
  assert.equal(count('season_users', 'season_id', active), 1);
});

test('deleteSeasonHistory refuses an unknown season', () => {
  const res = deleteSeasonHistory(999_999);
  assert.equal(res.ok, false);
});

test('deleteSeasonHistory removes a finished season with all its data', () => {
  const res = deleteSeasonHistory(finishedOne);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.removed, 1);
  for (const [table, column] of CHILD_TABLES) {
    assert.equal(count(table, column, finishedOne), 0, `${table} must be empty`);
  }
  // sent NFT records survive, detached from the deleted season
  const sent = giftRow('gift-sent');
  assert.equal(sent.status, 'sent');
  assert.equal(sent.season_id, null);
  assert.equal(sent.tier, null);
  // a prize nobody won goes back to the warehouse instead of being orphaned
  const unclaimed = giftRow('gift-unclaimed');
  assert.equal(unclaimed.status, 'in_warehouse');
  assert.equal(unclaimed.season_id, null);
  assert.equal(unclaimed.tier, null);
});

test('clearSeasonHistory removes every finished season and keeps the active one', () => {
  const res = clearSeasonHistory();
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.removed, 1);
  assert.equal(count('seasons', 'id', finishedTwo), 0);
  assert.equal(count('seasons', 'id', active), 1);
  assert.deepEqual(
    seasonHistory().map((h) => h.id),
    [active],
  );
  // prizes reserved for the next raffle are not history — they stay reserved
  const reserved = giftRow('gift-reserved');
  assert.equal(reserved.status, 'assigned');
  assert.equal(reserved.tier, 1);
  assert.equal(reserved.season_id, null);
  // nothing left to remove
  assert.deepEqual(clearSeasonHistory(), { ok: true, removed: 0 });
});

test('nftAnchor builds the t.me/nft link and escapes the name', () => {
  const a = nftAnchor('PlushPepe-123');
  assert.match(a, /href="https:\/\/t\.me\/nft\/PlushPepe-123"/);
  assert.match(a, /NFT «PlushPepe-123»<\/a>/);
  // a hostile name can not inject HTML into the announcement
  const evil = nftAnchor('<b>X</b>');
  assert.ok(!evil.includes('<b>'), 'the name must be escaped');
  assert.match(evil, /href="https:\/\/t\.me\/nft\/%3Cb%3EX%3C%2Fb%3E"/);
});

test('adminSeasonState: without an active raffle the prizes are the next-raffle reservations', async () => {  // the last raffle ends and its top prize was handed out
  db.prepare("UPDATE seasons SET status = 'finished', finished_at = ? WHERE id = ?").run(now, active);
  db.prepare(
    `INSERT INTO season_gifts (gift_id, name, status, tier, season_id, sent_to_user_id, sent_at, created_at)
     VALUES ('gift-last', 'Gift Last', 'sent', 1, ?, ?, ?, ?)`,
  ).run(active, userB, now, now);

  const state = await adminSeasonState();
  // the latest finished raffle is still reported…
  assert.equal(state.season?.id, active);
  assert.equal(state.season?.status, 'finished');
  // …but its prizes are history: the next raffle starts from the reservations
  assert.equal(state.prizes[0], reservedGiftId);
  assert.equal(state.prizes[1], null);
  assert.equal(state.prizes[2], null);
});

test('season state carries the account-level tutorial flags and intro mark', async () => {
  db.prepare('UPDATE users SET tutorial_done = 1, tutorial_step = 10, season_intro_seen = 1, season_intro_season = 999 WHERE id = ?').run(userB);
  const newSeason = db.prepare(
    `INSERT INTO seasons (name, status, duration_days, starts_at, ends_at, created_at) VALUES (?, 'active', 7, ?, ?, ?)`,
  );
  newSeason.run('Розыгрыш 4', now, now + 7 * DAY, now);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userB) as UserRow;

  const { season, state } = await getSeasonState(user);

  // the tutorial belongs to the account, not to the mode: the raffle state
  // must not report it as «not done» (that restarted the tutorial on every switch)
  assert.equal(state?.user.tutorialDone, true);
  assert.equal(state?.user.tutorialStep, 10);
  assert.equal(state?.user.seasonIntroSeen, true);
  // the intro replays per season: the stored mark is the LAST dismissed season id
  assert.equal(state?.user.seasonIntroSeason, 999);
  assert.notEqual(season?.id, 999); // …so this new raffle would show the intro again
  // the intro text needs the real starting balance
  assert.equal(season?.startBalance, SEASON_START_BALANCE);
});

test('resetSeasonUser keeps the tutorial flags — no onboarding restart', () => {
  const activeId = (db.prepare("SELECT id FROM seasons WHERE status = 'active' ORDER BY id DESC LIMIT 1").get() as { id: number }).id;
  const victim = userB; // tutorial_done = 1 since the projection test above
  db.prepare(
    `INSERT OR IGNORE INTO season_users (season_id, user_id, balance, last_collect_at, balance_updated_at, created_at)
     VALUES (?, ?, 25000, ?, ?, ?)`,
  ).run(activeId, victim, now, now, now);
  const res = resetSeasonUser(victim);
  assert.equal(res.ok, true);

  // the season account is wiped…
  const su = db
    .prepare('SELECT balance FROM season_users WHERE season_id = ? AND user_id = ?')
    .get(activeId, victim) as { balance: number };
  assert.equal(su.balance, SEASON_START_BALANCE);

  // …but the onboarding belongs to the main account — untouched
  const row = db.prepare('SELECT tutorial_done, tutorial_step FROM users WHERE id = ?').get(victim) as {
    tutorial_done: number;
    tutorial_step: number;
  };
  assert.equal(row.tutorial_done, 1, 'the tutorial must not restart after a season reset');
  assert.equal(row.tutorial_step, 10);
});

test('the season-reset DM does not reveal the raffle number', async () => {
  const { setNotifyBot } = await import('./notify.js');
  const sent: string[] = [];
  try {
    setNotifyBot({
      api: {
        sendMessage: async (_chat: unknown, text: string) => {
          sent.push(text);
          return {};
        },
      },
    } as never);

    const activeId = (db.prepare("SELECT id FROM seasons WHERE status = 'active' ORDER BY id DESC LIMIT 1").get() as { id: number }).id;
    const victim = Number(
      db
        .prepare('INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, NULL, 50000, ?, ?)')
        .run(910, now, now).lastInsertRowid,
    );
    db.prepare(
      `INSERT INTO season_users (season_id, user_id, balance, last_collect_at, balance_updated_at, created_at)
       VALUES (?, ?, 25000, ?, ?, ?)`,
    ).run(activeId, victim, now, now, now);

    const res = resetSeasonUser(victim);
    assert.equal(res.ok, true);
    assert.equal(sent.length, 1);
    // the numbering („Розыгрыш N“) is admin-only information
    assert.ok(!sent[0].includes('Розыгрыш'), 'the DM must not reveal the raffle number');
    assert.ok(sent[0].includes('обнулён'));
  } finally {
    setNotifyBot(null);
  }
});

test('after clearing the history the raffle numbering restarts from 1', () => {
  // finish the running raffle, wipe the whole history, start a new one
  db.prepare("UPDATE seasons SET status = 'finished', finished_at = ? WHERE status = 'active'").run(now);
  const cleared = clearSeasonHistory();
  assert.equal(cleared.ok, true);
  if (!cleared.ok) return;
  assert.ok(cleared.removed >= 1);

  const started = startSeason(7);
  assert.equal(started.ok, true);
  if (!started.ok) return;
  assert.equal(started.season.id, 1, 'the numbering restarts after the wipe');
  assert.equal(started.season.name, 'Розыгрыш 1');
  assert.deepEqual(
    seasonHistory().map((h) => [h.id, h.name]),
    [[1, 'Розыгрыш 1']],
  );
});

test('raffleDetailsText composes the /start second post with prizes and timer', () => {
  // «Розыгрыш 1» is running; its top prize is the gift bound by startSeason
  const text = raffleDetailsText();
  assert.ok(text, 'a running raffle must produce the post');
  assert.ok(text.includes('Сейчас проходит розыгрыш NFT'));
  assert.ok(text.includes('🥇'), 'tier lines are listed');
  assert.ok(text.includes('Gift Reserved'), 'the prize name is in the post');
  assert.ok(text.includes('⏳'), 'the timer line is there');
  assert.ok(text.includes('Автокликеры'), 'the clicker warning is kept');
  // no running raffle → no post at all
  db.prepare("UPDATE seasons SET status = 'finished', finished_at = ? WHERE status = 'active'").run(now);
  assert.equal(raffleDetailsText(), null);
});

test('setSeasonPrizes refuses while a raffle is active — prizes are locked', () => {
  // «Розыгрыш 1» from the previous test is running; startSeason() bound the
  // reserved gift to it — prizes of a running raffle must not be editable
  const res = setSeasonPrizes(reservedGiftId, null, null);
  assert.equal(res.ok, false);
  // the refused call changed nothing
  const reserved = giftRow('gift-reserved');
  assert.equal(reserved.status, 'assigned');
  assert.equal(reserved.tier, 1);
  const bound = db.prepare('SELECT season_id FROM season_gifts WHERE gift_id = ?').get('gift-reserved') as {
    season_id: number | null;
  };
  assert.notEqual(bound.season_id, null);
});

test('setSeasonPrizes works again once no raffle is active', () => {
  db.prepare("UPDATE seasons SET status = 'finished', finished_at = ? WHERE status = 'active'").run(now);
  // a fresh warehouse gift to pick for the next raffle
  const freshId = Number(
    db
      .prepare(
        `INSERT INTO season_gifts (gift_id, name, status, tier, season_id, sent_to_user_id, sent_at, created_at)
         VALUES ('gift-fresh', 'Gift Fresh', 'in_warehouse', NULL, NULL, NULL, NULL, ?)`,
      )
      .run(now).lastInsertRowid,
  );
  const res = setSeasonPrizes(freshId, null, null);
  assert.equal(res.ok, true);
  // the pick stays a pre-start reservation (season_id NULL), bound by startSeason()
  const row = db.prepare('SELECT status, tier, season_id FROM season_gifts WHERE id = ?').get(freshId) as {
    status: string;
    tier: number | null;
    season_id: number | null;
  };
  assert.equal(row.status, 'assigned');
  assert.equal(row.tier, 1);
  assert.equal(row.season_id, null);
});
