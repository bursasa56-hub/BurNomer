import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { UserRow } from './db/index.js';
import { activeQuestsFor, DAILY_QUESTS, questPeriodKey } from '@burnomer/shared';

process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const questsMod = await import('./quests.js');
const passMod = await import('./pass.js');

const now = Date.now();
let tgId = 11000;

/** Today's/this week's rotation — tests are written against it */
const DAILY = activeQuestsFor('daily', questPeriodKey('daily', new Date()));
const WEEKLY = activeQuestsFor('weekly', questPeriodKey('weekly', new Date()));
const byId = (list: typeof DAILY, id: string) => list.find((q) => q.id === id)!;

function newUser(): UserRow {
  tgId += 1;
  const id = Number(
    db.prepare('INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, NULL, 50000, ?, ?)').run(tgId, now, now).lastInsertRowid,
  );
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
}

function launchPass(): void {
  passMod.finishActivePass(); // no-op when nothing is active — launch is blocked otherwise
  const saved = passMod.savePassDraft({ name: 'q', endsInDays: 30 });
  assert.ok(saved.ok);
  assert.ok(passMod.launchPass(saved.draft.id).ok);
}

test('no active pass: no progress, no XP', () => {
  const user = newUser();
  const id = DAILY[1]!.id;
  questsMod.trackQuest(user.id, id, 10);
  const s = questsMod.questStates(user.id).daily.find((q) => q.id === id)!;
  assert.equal(s.progress, 0);
  const xp = (db.prepare('SELECT pass_xp FROM users WHERE id = ?').get(user.id) as { pass_xp: number }).pass_xp;
  assert.equal(xp, 0);
});

test('questStates shows only the active rotation (6 daily / 3 weekly)', () => {
  const user = newUser();
  const states = questsMod.questStates(user.id);
  assert.equal(states.daily.length, 6);
  assert.equal(states.weekly.length, 3);
  assert.ok(DAILY.every((d) => states.daily.some((s) => s.id === d.id)));
  assert.ok(WEEKLY.every((w) => states.weekly.some((s) => s.id === w.id)));
});

test('completion marks claimable without XP; claim pays once', () => {
  launchPass();
  const user = newUser();
  const xp = () => (db.prepare('SELECT pass_xp FROM users WHERE id = ?').get(user.id) as { pass_xp: number }).pass_xp;
  questsMod.trackQuest(user.id, 'login', 1);
  const s = questsMod.questStates(user.id).daily.find((q) => q.id === 'login')!;
  assert.equal(s.completed, true);
  assert.equal(s.claimed, false);
  assert.equal(xp(), 0, 'completion must NOT pay XP by itself');

  const claim = questsMod.claimQuest(user.id, 'login');
  assert.ok(claim.ok);
  assert.equal(claim.ok ? claim.xp : 0, 300);
  assert.equal(xp(), 300);

  const again = questsMod.claimQuest(user.id, 'login');
  assert.equal(again.ok, false);
  assert.equal(xp(), 300);
  const s2 = questsMod.questStates(user.id).daily.find((q) => q.id === 'login')!;
  assert.equal(s2.claimed, true);
});

test('claimQuest refuses incomplete quests, pays completed ones', () => {
  launchPass();
  const user = newUser();
  const def = DAILY.find((q) => q.target > 1);
  if (def) {
    questsMod.trackQuest(user.id, def.id, Math.max(1, Math.ceil(def.target / 2)));
    assert.equal(questsMod.claimQuest(user.id, def.id).ok, false, 'incomplete quest must not pay');
    questsMod.trackQuest(user.id, def.id, def.target);
    assert.ok(questsMod.claimQuest(user.id, def.id).ok);
  } else {
    // rotation with only instant quests: complete login and claim it
    questsMod.trackQuest(user.id, 'login', 1);
    assert.ok(questsMod.claimQuest(user.id, 'login').ok);
  }
});

test('quests outside today rotation do not progress', () => {
  const user = newUser();
  const active = new Set(DAILY.map((q) => q.id));
  const inactive = DAILY_QUESTS.find((q) => !active.has(q.id));
  if (!inactive) return; // rotation happens to cover the whole pool — nothing to assert
  questsMod.trackQuest(user.id, inactive.id, 999);
  assert.equal(questsMod.questStates(user.id).daily.some((q) => q.id === inactive.id), false);
  const xp = (db.prepare('SELECT pass_xp FROM users WHERE id = ?').get(user.id) as { pass_xp: number }).pass_xp;
  assert.equal(xp, 0);
});

test('sum quest accumulates and caps at target (generic over rotation)', () => {
  const user = newUser();
  const def = DAILY.find((q) => q.target > 1) ?? DAILY[0]!;
  const first = Math.max(1, Math.ceil(def.target / 2));
  questsMod.trackQuest(user.id, def.id, first);
  questsMod.trackQuest(user.id, def.id, def.target);
  const s = questsMod.questStates(user.id).daily.find((q) => q.id === def.id)!;
  assert.equal(s.progress, def.target);
  assert.equal(s.completed, true);
});

test('dailies_6 weekly max = active dailies completed today', () => {
  const user = newUser();
  for (const q of DAILY) questsMod.trackQuest(user.id, q.id, 999_999);
  const weekly = questsMod.questStates(user.id).weekly.find((q) => q.id === 'dailies_6')!;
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
  if (WEEKLY.some((q) => q.id === 'streak_3')) {
    const weekly = questsMod.questStates(fresh.id).weekly.find((q) => q.id === 'streak_3')!;
    assert.equal(weekly.progress, 3);
  }
});
