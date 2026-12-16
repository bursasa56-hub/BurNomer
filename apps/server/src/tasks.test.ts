import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { UserRow } from './db/index.js';

// Whole file runs on an in-memory DB: must be set before the db module loads
process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const { completeTask, checkSocialTask, getTaskStates } = await import('./tasks.js');
const { setNotifyBot } = await import('./notify.js');
const { resetPlayerProgress } = await import('./game.js');

let tgId = 9000;
const now = Date.now();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function newUser(): UserRow {
  tgId += 1;
  const id = Number(
    db
      .prepare('INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, NULL, 50000, ?, ?)')
      .run(tgId, now, now).lastInsertRowid,
  );
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
}

function balanceOf(userId: number): number {
  return (db.prepare('SELECT balance FROM users WHERE id = ?').get(userId) as { balance: number }).balance;
}

type CheckResult = Awaited<ReturnType<typeof checkSocialTask>>;
/** Narrows away the `{ ok: false, error }` variant so the test can read the fields */
function isResult(r: CheckResult): r is Exclude<CheckResult, { ok: false }> {
  return !('ok' in r);
}

test('task states: a fresh player has both subscription tasks uncompleted', () => {
  const states = getTaskStates(newUser().id);
  assert.deepEqual(
    states.map((s) => s.id),
    ['sub_channel', 'sub_chat'],
  );
  assert.ok(states.every((s) => !s.completed && s.completedAt === null));
});

test('completeTask credits the 5 000 reward exactly once', () => {
  const user = newUser();

  const first = completeTask(user.id, 'sub_channel');
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.already, false);
  assert.equal(first.reward, 5000);
  assert.equal(first.balance, 55000);

  const again = completeTask(user.id, 'sub_channel');
  assert.equal(again.ok, true);
  if (!again.ok) return;
  assert.equal(again.already, true);
  assert.equal(again.reward, 0);
  assert.equal(again.balance, 55000, 'a repeated check must not pay twice');

  // the other task is independent
  const other = completeTask(user.id, 'sub_chat');
  assert.equal(other.ok, true);
  if (!other.ok) return;
  assert.equal(other.reward, 5000);
  assert.equal(other.balance, 60000);

  assert.deepEqual(
    getTaskStates(user.id).map((s) => s.completed),
    [true, true],
  );
});

test('completeTask rejects unknown task ids', () => {
  const res = completeTask(newUser().id, 'nope');
  assert.equal(res.ok, false);
});

test('checkSocialTask: asks Telegram for the right chat, pays only a real subscriber, once', async () => {
  const calls: Array<[unknown, unknown]> = [];
  let status = 'left';
  // test double of the Telegram API — the only external dependency of the flow
  setNotifyBot({
    api: {
      getChatMember: async (chat: unknown, tg: unknown) => {
        calls.push([chat, tg]);
        return { status };
      },
    },
  } as never);

  const user = newUser();
  const notSubscribed = await checkSocialTask(user, 'sub_channel');
  assert.ok(isResult(notSubscribed));
  assert.equal(notSubscribed.completed, false);
  assert.equal(balanceOf(user.id), 50000, 'no subscription — no reward');
  assert.deepEqual(calls, [['@BurNomerNews', user.tg_id]]);

  // the player subscribes and checks again (after the 2 s throttle)
  status = 'member';
  await sleep(2100);
  const subscribed = await checkSocialTask(user, 'sub_channel');
  assert.ok(isResult(subscribed));
  assert.equal(subscribed.completed, true);
  assert.equal(subscribed.reward, 5000);
  assert.equal(balanceOf(user.id), 55000);
  assert.equal(user.balance, 55000);

  // a completed task short-circuits before Telegram and before the throttle
  calls.length = 0;
  const again = await checkSocialTask(user, 'sub_channel');
  assert.ok(isResult(again));
  assert.equal(again.reward, null);
  assert.equal(calls.length, 0);
  assert.equal(balanceOf(user.id), 55000);
  setNotifyBot(null);
});

test('auto-checks verify only — the reward waits for a manual press', async () => {
  try {
    setNotifyBot({ api: { getChatMember: async () => ({ status: 'member' }) } } as never);
    const user = newUser();

    // the silent auto-check (visibilitychange) verifies but never pays
    const auto = await checkSocialTask(user, 'sub_channel', false);
    assert.ok(isResult(auto));
    assert.equal(auto.completed, false);
    assert.equal(auto.subscribed, true);
    assert.equal(balanceOf(user.id), 50000, 'no money without the manual press');

    // the manual «Проверить» press is what claims the reward
    const manual = await checkSocialTask(user, 'sub_channel', true);
    assert.ok(isResult(manual));
    assert.equal(manual.completed, true);
    assert.equal(manual.reward, 5000);
    assert.equal(balanceOf(user.id), 55000);
  } finally {
    setNotifyBot(null);
  }
});

test('an unsubscribed player can never re-complete a claimed task', async () => {
  try {
    setNotifyBot({ api: { getChatMember: async () => ({ status: 'member' }) } } as never);
    const user = newUser();
    await checkSocialTask(user, 'sub_channel', true);
    assert.equal(balanceOf(user.id), 55000);

    // the player leaves the channel: the claim stands, no re-completion
    setNotifyBot({ api: { getChatMember: async () => ({ status: 'left' }) } } as never);
    const after = await checkSocialTask(user, 'sub_channel', true);
    assert.ok(isResult(after));
    assert.equal(after.completed, true);
    assert.equal(after.reward, null);
    assert.equal(balanceOf(user.id), 55000);
  } finally {
    setNotifyBot(null);
  }
});

test('resetPlayerProgress clears task rewards — they can be claimed again, but only manually', async () => {
  try {
    setNotifyBot({ api: { getChatMember: async () => ({ status: 'member' }) } } as never);
    const user = newUser();
    await checkSocialTask(user, 'sub_channel', true);
    assert.equal(balanceOf(user.id), 55000);

    db.prepare('UPDATE users SET username = ? WHERE id = ?').run('resetme', user.id);
    const reset = resetPlayerProgress('resetme');
    assert.equal(reset.ok, true);
    assert.deepEqual(
      getTaskStates(user.id).map((s) => s.completed),
      [false, false],
    );

    // subscribed + auto → still no money
    const auto = await checkSocialTask(user, 'sub_channel', false);
    assert.ok(isResult(auto));
    assert.equal(auto.completed, false);
    assert.equal(auto.subscribed, true);
    assert.equal(balanceOf(user.id), 50000);

    // the throttle only tracks manual presses — wait it out for the claim
    await sleep(2100);
    const manual = await checkSocialTask(user, 'sub_channel', true);
    assert.ok(isResult(manual));
    assert.equal(manual.reward, 5000);
    assert.equal(balanceOf(user.id), 55000);
  } finally {
    setNotifyBot(null);
  }
});
