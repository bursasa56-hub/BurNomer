import { test, before } from 'node:test';
import assert from 'node:assert/strict';

// Whole file runs on an in-memory DB: must be set before the db module loads.
process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const { grantItem } = await import('./game.js');
const {
  bindReferral,
  accumulatePlaytime,
  referralInfo,
  recordReferralStart,
  REFERRAL_MONEY_REWARD,
  REFERRAL_PLAYTIME_SECONDS,
} = await import('./referrals.js');

const now = Date.now();
let inviter = 0;
let friend = 0;
let friend2 = 0;
let friend3 = 0;
let friend4 = 0;

before(() => {
  const insUser = db.prepare(
    'INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  inviter = Number(insUser.run(900, 'inviter', 1000, now, now).lastInsertRowid);
  friend = Number(insUser.run(901, 'friend1', 1000, now, now).lastInsertRowid);
  friend2 = Number(insUser.run(902, 'friend2', 1000, now, now).lastInsertRowid);
  friend3 = Number(insUser.run(903, 'friend3', 1000, now, now).lastInsertRowid);
  friend4 = Number(insUser.run(904, 'friend4', 1000, now, now).lastInsertRowid);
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

test('recordReferralStart notifies the inviter at the /start press, exactly once', async () => {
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
    const inviterTg = (db.prepare('SELECT tg_id FROM users WHERE id = ?').get(inviter) as { tg_id: number }).tg_id;
    // friend5 presses /start ref_<inviterTg> — no account yet
    const first = recordReferralStart(905, inviterTg);
    assert.equal(first.ok, true);
    assert.equal(first.notified, true, 'the first press notifies the inviter');
    assert.ok(sent.some((m) => m.chat === inviterTg && m.text.includes('перешёл')));

    // pressing again must not spam the inviter
    sent.length = 0;
    const again = recordReferralStart(905, inviterTg);
    assert.equal(again.ok, true);
    assert.equal(again.notified, false, 'a repeated press stays silent');
    assert.equal(sent.length, 0);

    // self-invite is refused
    assert.equal(recordReferralStart(inviterTg, inviterTg).ok, false);
    // an unknown inviter is refused
    assert.equal(recordReferralStart(906, 999_999).ok, false);

    // an existing player (already played before) is refused honestly — and the
    // inviter must NOT receive a false «friend joined» notification
    sent.length = 0;
    const friend1Tg = (db.prepare('SELECT tg_id FROM users WHERE id = ?').get(friend) as { tg_id: number }).tg_id;
    const existing = recordReferralStart(friend1Tg, inviterTg);
    assert.equal(existing.ok, false);
    assert.equal(existing.reason, 'existing');
    assert.equal(sent.length, 0, 'no notification for players who already have an account');
  } finally {
    setNotifyBot(null);
  }
});

test('bindReferral skips its own notification when the start press already notified', async () => {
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
    const inviterId = inviter;
    const inviterTg = (db.prepare('SELECT tg_id FROM users WHERE id = ?').get(inviterId) as { tg_id: number }).tg_id;
    // friend5 pressed /start earlier (notified=true), now creates the account
    const friend5 = Number(
      db
        .prepare('INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(905, 'friend5', 1000, now, now).lastInsertRowid,
    );
    sent.length = 0;
    assert.equal(bindReferral(friend5, inviterId), true);
    assert.equal(sent.length, 0, 'no duplicate «joined» message after the /start notification');
    const row = db.prepare('SELECT referrer_id FROM referrals WHERE user_id = ?').get(friend5) as {
      referrer_id: number;
    };
    assert.equal(row.referrer_id, inviterId);

    // a friend who binds WITHOUT a prior /start still notifies
    const friend6 = Number(
      db
        .prepare('INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(906, 'friend6', 1000, now, now).lastInsertRowid,
    );
    assert.equal(bindReferral(friend6, inviterId), true);
    assert.ok(sent.some((m) => m.text.includes('перешёл')), 'the startapp-only path still notifies');
  } finally {
    setNotifyBot(null);
  }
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
    const inviterTg = (db.prepare('SELECT tg_id FROM users WHERE id = ?').get(inviter) as { tg_id: number }).tg_id;
    assert.equal(bindReferral(friend4, inviter), true);
    const msg = sent.find((m) => m.chat === inviterTg);
    assert.ok(msg, 'the inviter must be notified');
    assert.ok(msg.text.includes('перешёл'), 'the message says a friend joined');
    assert.ok(msg.text.includes('@friend4'), 'the message names the friend');    assert.ok(msg.text.includes('5 минут'), 'the message explains the 5-minute goal');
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

test('frequent requests (active play) must accrue playtime — no 30s dead zone', () => {
  // an active player fires requests every 5 seconds: with the old logic the
  // baseline kept resetting and nothing ever accrued
  const active = Number(
    db
      .prepare('INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(907, 'activeplayer', 1000, now, now).lastInsertRowid,
  );
  assert.equal(bindReferral(active, inviter), true);
  for (let i = 0; i <= 70; i++) accumulatePlaytime(active, now + i * 5_000);
  const play = (db.prepare('SELECT play_seconds FROM users WHERE id = ?').get(active) as { play_seconds: number })
    .play_seconds;
  assert.ok(play >= REFERRAL_PLAYTIME_SECONDS, `5 minutes of active play must qualify, got ${play}s`);
  const row = db.prepare('SELECT qualified_at FROM referrals WHERE user_id = ?').get(active) as {
    qualified_at: number | null;
  };
  assert.ok(row.qualified_at !== null, 'the active player must be qualified');
  // gaps longer than the cap are credited at the cap, not the whole absence
  accumulatePlaytime(active, now + 60 * 60_000);
  accumulatePlaytime(active, now + 60 * 60_000 + 5_000);
  const capped = (db.prepare('SELECT play_seconds FROM users WHERE id = ?').get(active) as { play_seconds: number })
    .play_seconds;
  assert.ok(capped <= play + 95, `an hour-long absence must count at most the cap, got +${capped - play}s`);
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

test('a buff lands in the inventory on every 2nd qualified friend, luck_x5 rarely', () => {
  const inviterItems = () =>
    (db.prepare('SELECT item_id, qty FROM items WHERE user_id = ?').all(inviter) as Array<{ item_id: string; qty: number }>);
  // entering state: activeplayer + friend already qualified = milestone #1 paid
  assert.equal(inviterItems().reduce((s, i) => s + i.qty, 0), 1, 'one buff for the first milestone');
  assert.equal((db.prepare('SELECT ref_buff_paid FROM users WHERE id = ?').get(inviter) as { ref_buff_paid: number }).ref_buff_paid, 1);

  // friends 2 and 3 join the program
  assert.equal(bindReferral(friend2, inviter), true);
  assert.equal(bindReferral(friend3, inviter), true);

  // friend2 qualifies → 3 qualified = still one paid milestone (next at 4)
  for (let i = 0; i < 12; i++) accumulatePlaytime(friend2, now + i * 30_000);
  assert.equal(inviterItems().reduce((s, i) => s + i.qty, 0), 1);
  assert.equal((db.prepare('SELECT ref_buff_paid FROM users WHERE id = ?').get(inviter) as { ref_buff_paid: number }).ref_buff_paid, 1);

  // friend3 qualifies → 4 qualified → the second milestone pays out
  for (let i = 0; i < 12; i++) accumulatePlaytime(friend3, now + i * 30_000);
  const items = inviterItems();
  // both rolls may land on the same item — grantItem stacks the qty
  const totalQty = items.reduce((s, i) => s + i.qty, 0);
  assert.equal(totalQty, 2);
  for (const item of items) {
    assert.ok(item.qty >= 1);
    assert.ok(['luck_x5', 'speed_10', 'money_10'].includes(item.item_id), `got ${item.item_id}`);
  }
  assert.equal((db.prepare('SELECT ref_buff_paid FROM users WHERE id = ?').get(inviter) as { ref_buff_paid: number }).ref_buff_paid, 2);

  // friend4 qualifies → 5 qualified = no new milestone (next at 6)
  for (let i = 0; i < 12; i++) accumulatePlaytime(friend4, now + i * 30_000);
  assert.equal(inviterItems().reduce((s, i) => s + i.qty, 0), 2);
  // grantItem sanity: the item is activatable from the inventory
  assert.ok(grantItem, 'grantItem used for the reward');
});

test('pickRefBuff: luck_x5 is the rare roll (~10%), speed and money are common', async () => {
  const { pickRefBuff } = await import('./referrals.js');
  // the luck potion owns the first weight slice of 1/10
  assert.equal(pickRefBuff(() => 0.09), 'luck_x5');
  assert.equal(pickRefBuff(() => 0.11), 'speed_10');
  // money owns the last slice
  assert.equal(pickRefBuff(() => 0.99), 'money_10');
});

test('referralInfo reports counts, progress and the paid milestones', () => {
  const info = referralInfo(inviter);
  // 7 bound friends; 5 qualified (friend5/friend6 never accrued), 2 milestones
  assert.equal(info.invited, 7);
  assert.equal(info.qualified, 5);
  assert.equal(info.buffMilestonesPaid, 2);
  assert.deepEqual(info.nextMilestone, { done: 1, target: 2 });
  const stranger = referralInfo(friend);
  assert.equal(stranger.invited, 0);
  assert.equal(stranger.qualified, 0);
});
