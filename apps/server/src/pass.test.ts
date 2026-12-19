import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { UserRow } from './db/index.js';

process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const passMod = await import('./pass.js');

const now = Date.now();
let tgId = 9000;

function newUser(): UserRow {
  tgId += 1;
  const id = Number(
    db.prepare('INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, NULL, 50000, ?, ?)').run(tgId, now, now).lastInsertRowid,
  );
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
}

function launchTestPass(): number {
  passMod.finishActivePass(); // no-op when nothing is active — launch is blocked otherwise
  const saved = passMod.savePassDraft({ name: 'Тест пасс', endsInDays: 30 });
  assert.ok(saved.ok);
  const launched = passMod.launchPass(saved.draft.id);
  assert.ok(launched.ok);
  return launched.ok ? launched.pass.id : 0;
}

test('claim: money reward credits balance once; wrong level refused', () => {
  const passId = launchTestPass();
  passMod.setPassReward(passId, 1, 'free', 'money', '25000');
  passMod.setPassReward(passId, 2, 'premium', 'item', 'luck_x2');

  const user = newUser(); // xp 0 → level 1 → level-1 reward is reachable
  const res = passMod.claimPassReward(user, 1, 'free');
  assert.ok(res.ok);
  const balance = (db.prepare('SELECT balance FROM users WHERE id = ?').get(user.id) as { balance: number }).balance;
  assert.equal(balance, 75000);

  const again = passMod.claimPassReward(user, 1, 'free');
  assert.equal(again.ok, false);

  db.prepare('UPDATE users SET pass_xp = 500 WHERE id = ?').run(user.id); // still level 1
  const lvl2 = passMod.claimPassReward(user, 2, 'premium');
  assert.equal(lvl2.ok, false);
});

test('claim: premium track requires premium purchase', () => {
  const passId = launchTestPass();
  passMod.setPassReward(passId, 1, 'premium', 'item', 'speed_5');
  const user = newUser();
  const res = passMod.claimPassReward(user, 1, 'premium');
  assert.equal(res.ok, false);
  passMod.grantPremium(user.id, passId);
  const res2 = passMod.claimPassReward(user, 1, 'premium');
  assert.ok(res2.ok);
});

test('getPassState: level, premium flag, claimed list, rewards', () => {
  const passId = launchTestPass();
  passMod.setPassReward(passId, 1, 'free', 'money', '1000');
  const user = newUser();
  db.prepare('UPDATE users SET pass_xp = ?, pass_premium_pass_id = ? WHERE id = ?').run(2500, passId, user.id);
  passMod.claimPassReward(user, 1, 'free');
  const state = passMod.getPassState(user);
  assert.equal(state.pass?.id, passId);
  assert.equal(state.level, 3);
  assert.equal(state.premium, true);
  assert.deepEqual(state.claimed, ['1:free']);
  assert.equal(state.levels[0]!.free?.kind, 'money');
});

test('launch resets XP and premium for everyone; blocked while another pass is active', () => {
  const first = launchTestPass();
  const user = newUser();
  db.prepare('UPDATE users SET pass_xp = 5000, pass_premium_pass_id = ? WHERE id = ?').run(first, user.id);
  // a second draft cannot launch while the first is active
  const saved = passMod.savePassDraft({ name: 'Второй', endsInDays: 30 });
  assert.ok(saved.ok);
  const blocked = passMod.launchPass(saved.draft.id);
  assert.equal(blocked.ok, false);
  const activeBefore = passMod.getActivePass();
  assert.equal(activeBefore?.id, first);
  passMod.finishActivePass();
  const launched = passMod.launchPass(saved.draft.id);
  assert.ok(launched.ok);
  const second = launched.ok ? launched.pass.id : 0;
  const row = db.prepare('SELECT pass_xp, pass_premium_pass_id FROM users WHERE id = ?').get(user.id) as { pass_xp: number; pass_premium_pass_id: number | null };
  assert.equal(row.pass_xp, 0);
  assert.equal(row.pass_premium_pass_id, null);
  const statuses = db.prepare('SELECT id, status FROM passes ORDER BY id').all() as Array<{ id: number; status: string }>;
  assert.equal(statuses.find((p) => p.id === first)!.status, 'finished');
  assert.equal(statuses.find((p) => p.id === second)!.status, 'active');
});

test('countClaimable counts reachable unclaimed rewards', () => {
  const passId = launchTestPass();
  passMod.setPassReward(passId, 1, 'free', 'money', '1000');
  passMod.setPassReward(passId, 2, 'free', 'money', '2000');
  passMod.setPassReward(passId, 2, 'premium', 'item', 'luck_x2');
  const user = newUser();
  db.prepare('UPDATE users SET pass_xp = 1500, pass_premium_pass_id = ? WHERE id = ?').run(passId, user.id);
  assert.equal(passMod.countClaimable(user), 3); // 1:free + 2:free + 2:premium (premium bought)
});

test('adminPassState: current pass with rewards and premiumBuyers', () => {
  const passId = launchTestPass();
  passMod.setPassReward(passId, 5, 'free', 'money', '30000');
  const user = newUser();
  passMod.grantPremium(user.id, passId);
  const state = passMod.adminPassState();
  assert.equal(state.current?.id, passId);
  assert.equal(state.current?.premiumBuyers, 1);
  assert.equal(state.current?.levels[4]!.free?.value, '30000');
  assert.equal(state.drafts.length, 0);
});

test('finishActivePass finishes the active pass; claim is refused after', () => {
  const passId = launchTestPass();
  passMod.setPassReward(passId, 1, 'free', 'money', '1000');
  const user = newUser();
  assert.ok(passMod.finishActivePass().ok);
  assert.equal(passMod.getActivePass(), null);
  const again = passMod.finishActivePass();
  assert.equal(again.ok, false);
  const claim = passMod.claimPassReward(user, 1, 'free');
  assert.equal(claim.ok, false);
  const statuses = db.prepare('SELECT id, status FROM passes ORDER BY id').all() as Array<{ id: number; status: string }>;
  assert.equal(statuses.find((p) => p.id === passId)!.status, 'finished');
});

test('duplicatePass copies a pass with rewards into a new draft', () => {
  const sourceId = launchTestPass();
  passMod.setPassReward(sourceId, 3, 'free', 'money', '15000');
  passMod.setPassReward(sourceId, 3, 'premium', 'item', 'luck_x5');
  const res = passMod.duplicatePass(sourceId);
  assert.ok(res.ok);
  const draft = res.ok ? res.draft : null;
  assert.equal(draft?.status, 'draft');
  assert.ok(draft!.name.includes('копия'));
  assert.equal(draft!.premium_price_stars, 1000);
  const rewards = db.prepare('SELECT level, track, kind, value FROM pass_rewards WHERE pass_id = ? ORDER BY level, track').all(draft!.id) as Array<{ level: number; track: string; kind: string; value: string }>;
  assert.equal(rewards.length, 2);
  assert.deepEqual(rewards.map((r) => [r.level, r.track, r.value]), [[3, 'free', '15000'], [3, 'premium', 'luck_x5']]);
});
