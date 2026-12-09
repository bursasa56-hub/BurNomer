import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rollRarity, RARITIES, RARITY_ORDER } from './rarity';
import { generatePlate, computePrice, detectModifiers, randomRolls, REGIONS, MODIFIER_LABELS } from './plate';
import { computeStats, canBuyNode, UPGRADE_NODES_BY_BRANCH, plateIncomePerHour, BASE_COOLDOWN_MS } from './upgrades';
import { START_BALANCE, SPIN_COST } from './economy';

function mulberry32(seed: number): { next(): number } {
  let a = seed;
  const next = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next };
}

test('rollRarity without luck is mostly common', () => {
  const rng = mulberry32(1);
  const counts: Record<string, number> = {};
  for (let i = 0; i < 10000; i++) {
    const r = rollRarity(0, rng.next());
    counts[r] = (counts[r] ?? 0) + 1;
  }
  assert.ok(counts['common']! > 7000, `common expected >70%, got ${counts['common']}`);
  assert.ok((counts['uncommon'] ?? 0) > 1500, `uncommon expected >15%, got ${counts['uncommon']}`);
  assert.ok((counts['legendary'] ?? 0) < 20, `legendary expected <0.2%, got ${counts['legendary']}`);
});

test('luck increases rare spawns', () => {
  const rng = mulberry32(2);
  let lucky = 0;
  let base = 0;
  for (let i = 0; i < 20000; i++) {
    const roll = rng.next();
    if (rollRarity(0, roll) !== 'common') base++;
    if (rollRarity(3, roll) !== 'common') lucky++;
  }
  assert.ok(lucky > base * 1.3, `luck should boost rares: base=${base} lucky=${lucky}`);
});

test('rarity weights sum sanity', () => {
  for (const id of RARITY_ORDER) {
    assert.ok(RARITIES[id].basePrice > 0);
    assert.ok(RARITIES[id].oneIn > 0);
  }
});

test('detectModifiers finds pairs', () => {
  assert.equal(detectModifiers('K744KA', 1).twoDigits, true);
  assert.equal(detectModifiers('K744KA', 1).threeDigits, false);
  assert.equal(detectModifiers('K777KA', 1).threeDigits, true);
  assert.equal(detectModifiers('K777KA', 1).twoDigits, false);
  assert.equal(detectModifiers('A123BB', 1).doubleLetters, true);
  assert.equal(detectModifiers('A123AB', 1).doubleLetters, false);
  assert.equal(detectModifiers('A101AA', 1).palindrome, true);
  assert.equal(detectModifiers('A707AB', 1).palindrome, true);
  assert.equal(detectModifiers('A707AB', 0.4).old, true);
  assert.equal(detectModifiers('A707AB', 0.6).old, false);
});

test('computePrice multiplies modifiers', () => {
  const mods = { doubleLetters: true, twoDigits: true, threeDigits: false, palindrome: false, old: true };
  // base 1500 * 1.5 * 1.3 * 0.75 * quality 1 * region 1
  assert.equal(computePrice('common', mods, 1, 1), 2194);
  const none = { doubleLetters: false, twoDigits: false, threeDigits: false, palindrome: false, old: false };
  assert.equal(computePrice('common', none, 0.5, 1), 750);
});

test('generatePlate is deterministic given rolls', () => {
  const rolls = randomRolls(mulberry32(3));
  const a = generatePlate(0, rolls);
  const b = generatePlate(0, rolls);
  assert.deepEqual(a, b);
  assert.match(a.chars, /^[ABEKMHOPCTYX]\d{3}[ABEKMHOPCTYX]{2}$/);
  assert.ok(REGIONS.some((r) => r.code === a.region));
  assert.ok(a.quality >= 0.5 && a.quality <= 1);
});

test('legendary plate is expensive', () => {
  const rolls = randomRolls(mulberry32(42));
  let found = false;
  for (let seed = 0; seed < 3000 && !found; seed++) {
    const p = generatePlate(0, randomRolls(mulberry32(seed)));
    if (p.rarity === 'legendary') {
      assert.ok(p.price >= RARITIES.legendary.basePrice * 0.3);
      found = true;
    }
  }
  assert.ok(found, 'legendary should appear in 3000 rolls');
});

test('computeStats aggregates purchases', () => {
  const stats = computeStats(['speed_1', 'speed_2', 'luck_1', 'luck_2', 'slot_1', 'auto_spin', 'auto_sell', 'multispin_x2']);
  assert.equal(stats.cooldownMs, Math.round(BASE_COOLDOWN_MS * 0.97 * 0.97));
  assert.equal(stats.luck, 0.6);
  assert.equal(stats.maxSpins, 2);
  assert.equal(stats.slots, 3);
  assert.equal(stats.autoSpin, true);
  assert.equal(stats.autoSell, true);
});

test('upgrade tree requires previous node', () => {
  assert.equal(canBuyNode([], 'speed_1'), true);
  assert.equal(canBuyNode([], 'speed_2'), false);
  assert.equal(canBuyNode(['speed_1'], 'speed_2'), true);
  assert.equal(canBuyNode(['speed_1'], 'speed_1'), false);
  // multi-spin chain continues after speed_10
  assert.equal(canBuyNode(UPGRADE_NODES_BY_BRANCH.speed.filter((n) => !n.id.startsWith('multispin')).map((n) => n.id), 'multispin_x2'), true);
  // auto branches are independent (no requirements)
  assert.equal(canBuyNode(['auto_spin'], 'auto_sell'), true);
  assert.equal(canBuyNode([], 'auto_sell'), true);
});

test('economy constants', () => {
  assert.equal(START_BALANCE, 30000);
  assert.equal(SPIN_COST, 2500);
  assert.equal(plateIncomePerHour(10000), 50);
  assert.ok(Object.keys(MODIFIER_LABELS).length === 5);
});
