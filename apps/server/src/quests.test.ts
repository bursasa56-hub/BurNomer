import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { UserRow } from './db/index.js';

process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const questsMod = await import('./quests.js');
const passMod = await import('./pass.js');

const now = Date.now();
let tgId = 11000;

function newUser(): UserRow {
  tgId += 1;
  const id = Number(
    db.prepare('INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, NULL, 50000, ?, ?)').run(tgId, now, now).lastInsertRowid,
  );
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
}

function launchPass(): void {
  passMod.savePassDraft({ name: 'q', endsInDays: 30 });
  assert.ok(passMod.launchPass().ok);
}

test('no active pass: no progress, no XP', () => {
  const user = newUser();
  questsMod.trackQuest(user.id, 'spin_50', 10);
  const s = questsMod.questStates(user.id).daily.find((q) => q.id === 'spin_50')!;
  assert.equal(s.progress, 0);
  const xp = (db.prepare('SELECT pass_xp FROM users WHERE id = ?').get(user.id) as { pass_xp: number }).pass_xp;
  assert.equal(xp, 0);
});

test('completion pays XP once; repeat tracking is a no-op', () => {
  launchPass();
  const user = newUser();
  questsMod.trackQuest(user.id, 'login', 1);
  const s = questsMod.questStates(user.id).daily.find((q) => q.id === 'login')!;
  assert.equal(s.completed, true);
  const xp = () => (db.prepare('SELECT pass_xp FROM users WHERE id = ?').get(user.id) as { pass_xp: number }).pass_xp;
  assert.equal(xp(), 300);
  questsMod.trackQuest(user.id, 'login', 1);
  assert.equal(xp(), 300);
});

test('sum quest accumulates and caps at target', () => {
  const user = newUser();
  questsMod.trackQuest(user.id, 'spin_50', 45);
  questsMod.trackQuest(user.id, 'spin_50', 45);
  const s = questsMod.questStates(user.id).daily.find((q) => q.id === 'spin_50')!;
  assert.equal(s.progress, 50);
  assert.equal(s.completed, true);
});

test('money quest sales_100k accumulates sums', () => {
  const user = newUser();
  questsMod.trackQuest(user.id, 'sales_100k', 60_000);
  questsMod.trackQuest(user.id, 'sales_100k', 60_000);
  const s = questsMod.questStates(user.id).daily.find((q) => q.id === 'sales_100k')!;
  assert.equal(s.progress, 100_000);
  assert.equal(s.completed, true);
});

test('dailies_6 weekly max = dailies completed today', () => {
  const user = newUser();
  for (const q of ['login', 'spin_50', 'sell_market', 'buy_market', 'collect_income', 'activate_buff', 'equip_plate']) {
    questsMod.trackQuest(user.id, q, 999);
  }
  const weekly = questsMod.questStates(user.id).weekly.find((q) => q.id === 'dailies_6')!;
  // 7 dailies completed, but the reported progress is capped at the target (6)
  assert.equal(weekly.progress, 6);
  assert.equal(weekly.completed, true);
});

test('ensureDailyLogin: streak increments on consecutive days, noop same day', () => {
  launchPass();
  const user = newUser();
  questsMod.ensureDailyLogin(user);
  assert.equal(user.streak_days, 1);
  questsMod.ensureDailyLogin(user);
  assert.equal(user.streak_days, 1);
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  db.prepare('UPDATE users SET last_active_date = ?, streak_days = 2 WHERE id = ?').run(ymd, user.id);
  const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow;
  questsMod.ensureDailyLogin(fresh);
  const row = db.prepare('SELECT streak_days FROM users WHERE id = ?').get(user.id) as { streak_days: number };
  assert.equal(row.streak_days, 3);
  const weekly = questsMod.questStates(fresh.id).weekly.find((q) => q.id === 'streak_3')!;
  assert.equal(weekly.progress, 3);
});

test('popQuestToast returns and clears the pending toast', () => {
  const user = newUser();
  questsMod.trackQuest(user.id, 'login', 1);
  const toast = questsMod.popQuestToast(user.id);
  assert.ok(toast !== null && toast.includes('300'));
  assert.equal(questsMod.popQuestToast(user.id), null);
});
