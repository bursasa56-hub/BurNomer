import { test } from 'node:test';
import assert from 'node:assert/strict';
import { XP_PER_LEVEL, MAX_PASS_LEVEL, passLevelFromXp, rewardIcon, rewardLabel } from './pass';

test('passLevelFromXp: 1000 XP per level, cap at MAX', () => {
  assert.equal(passLevelFromXp(0), 1);
  assert.equal(passLevelFromXp(999), 1);
  assert.equal(passLevelFromXp(XP_PER_LEVEL), 2);
  assert.equal(passLevelFromXp(99_000), 100);
  assert.equal(passLevelFromXp(500_000), MAX_PASS_LEVEL);
  assert.equal(passLevelFromXp(-5), 1);
});

test('reward helpers: money and item', () => {
  assert.equal(rewardIcon({ kind: 'money', value: '50000' }), '💰');
  assert.equal(rewardIcon({ kind: 'item', value: 'luck_x2' }), '🍀');
  assert.equal(rewardLabel({ kind: 'money', value: '50000' }), '50\u00A0000 ₽');
  assert.equal(rewardLabel({ kind: 'item', value: 'luck_x2' }), 'Зелье удачи ×2');
});
