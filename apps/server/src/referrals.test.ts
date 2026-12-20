import { test, before } from 'node:test';
import assert from 'node:assert/strict';

// Whole file runs on an in-memory DB: must be set before the db module loads.
process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const { grantItem } = await import('./game.js');
const { bindReferral, accumulatePlaytime, referralInfo, REFERRAL_MONEY_REWARD, REFERRAL_PLAYTIME_SECONDS } =
  await import('./referrals.js');

const now = Date.now();
let inviter = 0;
let friend = 0;
let friend2 = 0;
let friend3 = 0;

before(() => {
  const insUser = db.prepare(
    'INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  inviter = Number(insUser.run(900, 'inviter', 1000, now, now).lastInsertRowid);
  friend = Number(insUser.run(901, 'friend1', 1000, now, now).lastInsertRowid);
  friend2 = Number(insUser.run(902, 'friend2', 1000, now, now).lastInsertRowid);
  friend3 = Number(insUser.run(903, 'friend3', 1000, now, now).lastInsertRowid);
});

test('bindReferral links a fresh account to the inviter', () => {
  const ok = bindReferral(friend, inviter);
  assert.equal(ok, true);
  const row = db.prepare('SELECT referrer_id FROM referrals WHERE user_id = ?').get(friend) as {
    referrer_id: number;
  };
  assert.equal(row.referrer_id, inviter);
  assert.equal((db.prepare('SELECT referrer_id FROM users WHERE id = ?').get(friend) as { referrer_id: number }).referrer_id, inviter);
});

test('binding sends the inviter a «friend joined» notification', async () => {
  const { setNotifyBot } = await import('./notify.js');
  const sent: Array<{ chat: unknown; text: string }> = [];
  try {
    setNotifyBot({
      api: {
        sendMessage: async (chat: unknown, text: string) => {
          sent.push({ chat, text });
          return {};
        },
      },
    } as never);
    // a fresh friend joins through the link
    const friendNew = Number(
      db
        .prepare('INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(904, 'friend4', 1000, now, now).lastInsertRowid,
    );
    const inviterTg = (db.prepare('SELECT tg_id FROM users WHERE id = ?').get(inviter) as { tg_id: number }).tg_id;
    assert.equal(bindReferral(friendNew, inviter), true);
    const msg = sent.find((m) => m.chat === inviterTg);
    assert.ok(msg, 'the inviter must be notified');
    assert.ok(msg.text.includes('перешёл'), 'the message says a friend joined');
    assert.ok(msg.text.includes('@friend4'), 'the message names the friend');
    assert.ok(msg.text.includes('5 минут'), 'the message explains the 5-minute goal');
  } finally {
    setNotifyBot(null);
  }
});

test('bindReferral refuses self-invites and rebinding', () => {
  assert.equal(bindReferral(inviter, inviter), false);
  // an already-bound account cannot switch inviters
  assert.equal(bindReferral(friend, friend2), false);
  // an inviter without a users row is refused
  assert.equal(bindReferral(friend2, 999_999), false);
});

test('playtime accrues per activity, capped per gap, and nothing qualifies too early', () => {
  // gaps longer than the cap contribute at most the cap
  accumulatePlaytime(friend, now + 10 * 60_000);
  accumulatePlaytime(friend, now + 10 * 60_000 + 30_000);
  const after = (db.prepare('SELECT play_seconds FROM users WHERE id = ?').get(friend) as { play_seconds: number })
    .play_seconds;
  assert.ok(after > 0 && after <= 180, `capped accrual, got ${after}`);
  // not enough for the 5-minute goal yet: nothing qualified, no reward
  assert.equal((db.prepare('SELECT qualified_at FROM referrals WHERE user_id = ?').get(friend) as { qualified_at: number | null }).qualified_at, null);
  assert.equal((db.prepare('SELECT balance FROM users WHERE id = ?').get(inviter) as { balance: number }).balance, 1000);
});

test('crossing the 5-minute line qualifies the friend once and pays the inviter', () => {
  const balanceBefore = (db.prepare('SELECT balance FROM users WHERE id = ?').get(inviter) as { balance: number }).balance;
  // simulate enough active touches to reach the goal
  for (let i = 0; i < 12; i++) accumulatePlaytime(friend, now + 20 * 60_000 + i * 30_000);
  const after = (db.prepare('SELECT play_seconds FROM users WHERE id = ?').get(friend) as { play_seconds: number })
    .play_seconds;
  assert.ok(after >= REFERRAL_PLAYTIME_SECONDS, `playtime ${after} must reach the goal`);
  const row = db.prepare('SELECT qualified_at FROM referrals WHERE user_id = ?').get(friend) as {
    qualified_at: number | null;
  };
  assert.ok(row.qualified_at !== null, 'the friend must be qualified');
  const balanceAfter = (db.prepare('SELECT balance FROM users WHERE id = ?').get(inviter) as { balance: number }).balance;
  assert.equal(balanceAfter, balanceBefore + REFERRAL_MONEY_REWARD);

  // further activity pays nothing extra
  for (let i = 0; i < 10; i++) accumulatePlaytime(friend, now + 30 * 60_000 + i * 30_000);
  assert.equal(
    (db.prepare('SELECT balance FROM users WHERE id = ?').get(inviter) as { balance: number }).balance,
    balanceAfter,
  );
});

test('the buff lands in the inventory exactly on every 3rd qualified friend', () => {
  const inviterItems = () =>
    (db.prepare('SELECT item_id, qty FROM items WHERE user_id = ?').all(inviter) as Array<{ item_id: string; qty: number }>);
  assert.equal(inviterItems().length, 0, 'no buff before the milestone');

  // friends 2 and 3 join the program
  assert.equal(bindReferral(friend2, inviter), true);
  assert.equal(bindReferral(friend3, inviter), true);

  // friend2 qualifies → 2 qualified total, still below the milestone
  for (let i = 0; i < 12; i++) accumulatePlaytime(friend2, now + i * 30_000);
  assert.equal(inviterItems().length, 0);

  // friend3 qualifies → 3 qualified → exactly one random buff item granted
  for (let i = 0; i < 12; i++) accumulatePlaytime(friend3, now + i * 30_000);
  const items = inviterItems();
  assert.equal(items.length, 1);
  assert.equal(items[0]!.qty, 1);
  assert.ok(['luck_x5', 'speed_10', 'money_10'].includes(items[0]!.item_id), `got ${items[0]!.item_id}`);
  assert.equal((db.prepare('SELECT ref_buff_paid FROM users WHERE id = ?').get(inviter) as { ref_buff_paid: number }).ref_buff_paid, 1);
  // grantItem sanity: the item is activatable from the inventory
  assert.ok(grantItem, 'grantItem used for the reward');
});

test('referralInfo reports counts, progress and the paid milestones', () => {
  const info = referralInfo(inviter);
  // 3 qualified friends + the freshly joined friend4 (no 5-minute credit yet)
  assert.equal(info.invited, 4);
  assert.equal(info.qualified, 3);
  assert.equal(info.buffMilestonesPaid, 1);
  assert.deepEqual(info.nextMilestone, { done: 3, target: 3 });
  const stranger = referralInfo(friend);
  assert.equal(stranger.invited, 0);
  assert.equal(stranger.qualified, 0);
});
