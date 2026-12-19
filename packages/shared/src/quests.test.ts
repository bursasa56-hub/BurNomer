import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DAILY_QUESTS,
  WEEKLY_QUESTS,
  questPeriodKey,
  activeQuestsFor,
  DAILY_ACTIVE_COUNT,
  WEEKLY_ACTIVE_COUNT,
} from './quests';

test('quest pools: 12 daily x300, 5 weekly x1000, unique ids', () => {
  assert.equal(DAILY_QUESTS.length, 12);
  assert.equal(WEEKLY_QUESTS.length, 5);
  assert.ok(DAILY_QUESTS.every((q) => q.xp === 300));
  assert.ok(WEEKLY_QUESTS.every((q) => q.xp === 1000));
  const ids = new Set([...DAILY_QUESTS, ...WEEKLY_QUESTS].map((q) => q.id));
  assert.equal(ids.size, 17);
  assert.ok(!ids.has('activate_buff'), 'buff activation requires donation — must not be a quest');
  assert.ok(ids.has('sell'), 'sell quest exists');
  assert.ok(ids.has('sell_on_market'), 'market sell quest exists');
});

test('daily period key rolls over at midnight (local)', () => {
  assert.equal(questPeriodKey('daily', new Date(2026, 11, 18, 23, 59)), 'd:2026-12-18');
  assert.equal(questPeriodKey('daily', new Date(2026, 11, 19, 0, 0)), 'd:2026-12-19');
});

test('weekly period key: Monday start, ISO week', () => {
  assert.equal(questPeriodKey('weekly', new Date(2026, 11, 16, 12, 0)), 'w:2026-W51');
  assert.equal(questPeriodKey('weekly', new Date(2026, 11, 20, 23, 59)), 'w:2026-W51');
  assert.equal(questPeriodKey('weekly', new Date(2026, 11, 21, 0, 0)), 'w:2026-W52');
});

test('rotation: 6 daily / 3 weekly, anchors always in, deterministic per key', () => {
  const d1 = activeQuestsFor('daily', 'd:2026-12-18');
  const d1again = activeQuestsFor('daily', 'd:2026-12-18');
  const d2 = activeQuestsFor('daily', 'd:2026-12-19');
  assert.equal(d1.length, DAILY_ACTIVE_COUNT);
  assert.equal(DAILY_ACTIVE_COUNT, 6);
  assert.deepEqual(d1.map((q) => q.id), d1again.map((q) => q.id), 'same key → same selection');
  assert.ok(d1.some((q) => q.id === 'login'), 'login anchor always active');
  assert.ok(d1.every((q) => DAILY_QUESTS.includes(q)), 'selection ⊆ pool');

  const w1 = activeQuestsFor('weekly', 'w:2026-W51');
  const w1again = activeQuestsFor('weekly', 'w:2026-W51');
  const w2 = activeQuestsFor('weekly', 'w:2026-W52');
  assert.equal(w1.length, WEEKLY_ACTIVE_COUNT);
  assert.equal(WEEKLY_ACTIVE_COUNT, 3);
  assert.deepEqual(w1.map((q) => q.id), w1again.map((q) => q.id));
  assert.ok(w1.some((q) => q.id === 'dailies_6'), 'dailies_6 anchor always active');
  assert.ok(w1.every((q) => WEEKLY_QUESTS.includes(q)));
});

test('rotation varies across days', () => {
  const seen = new Set<string>();
  for (let day = 1; day <= 14; day++) {
    const key = `d:2026-12-${String(day).padStart(2, '0')}`;
    seen.add(activeQuestsFor('daily', key).map((q) => q.id).join(','));
  }
  assert.ok(seen.size > 1, 'different days should not all share one selection');
});
