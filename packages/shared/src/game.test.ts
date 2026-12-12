import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rollRarity, bumpRarity, RARITIES, RARITY_ORDER } from './rarity';
import { generatePlate, computePrice, detectModifiers, randomRolls, REGIONS, MODIFIER_LABELS } from './plate';
import { computeStats, canBuyNode, plateIncomePerHour, BASE_COOLDOWN_MS } from './upgrades';
import { dailyDayToClaim, dailyStateFor } from './daily';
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
  assert.ok(counts['common']! > 6500, `common expected >65%, got ${counts['common']}`);
  assert.ok((counts['uncommon'] ?? 0) > 1500, `uncommon expected >15%, got ${counts['uncommon']}`);
  assert.ok((counts['legendary'] ?? 0) < 12, `legendary expected <0.12%, got ${counts['legendary']}`);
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

test('seven rarity tiers exist', () => {
  assert.equal(RARITY_ORDER.length, 7);
  assert.equal(RARITIES.mythic.name, 'Мифический');
  assert.equal(RARITIES.secret.name, 'Секрет');
  assert.ok(RARITIES.legendary.basePrice > RARITIES.mythic.basePrice);
  assert.ok(RARITIES.secret.basePrice > RARITIES.legendary.basePrice);
});

test('bumpRarity caps at legendary', () => {
  assert.equal(bumpRarity('common'), 'uncommon');
  assert.equal(bumpRarity('epic'), 'mythic');
  assert.equal(bumpRarity('mythic'), 'legendary');
  assert.equal(bumpRarity('legendary'), 'legendary');
});

test('detectModifiers finds pairs and sequences', () => {
  assert.equal(detectModifiers('K744KA', 1).twoDigits, true);
  assert.equal(detectModifiers('K744KA', 1).threeDigits, false);
  assert.equal(detectModifiers('K777KA', 1).threeDigits, true);
  assert.equal(detectModifiers('K777KA', 1).twoDigits, false);
  assert.equal(detectModifiers('A123BB', 1).straight, true);
  assert.equal(detectModifiers('A321BB', 1).straight, true);
  assert.equal(detectModifiers('A456BB', 1).straight, true);
  assert.equal(detectModifiers('A124BB', 1).straight, false);
  assert.equal(detectModifiers('A101AA', 1).palindrome, true);
  assert.equal(detectModifiers('A707AB', 1).palindrome, true);
  assert.equal(detectModifiers('A707AB', 0.4).old, true);
  assert.equal(detectModifiers('A707AB', 0.6).old, false);
});

test('computePrice multiplies modifiers', () => {
  const mods = { doubleLetters: true, twoDigits: true, threeDigits: false, palindrome: false, straight: false, old: true };
  // base 1500 * 1.5 * 1.3 * 0.75 * quality 1 * region 1
  assert.equal(computePrice('common', mods, 1, 1), 2194);
  const none = { doubleLetters: false, twoDigits: false, threeDigits: false, palindrome: false, straight: false, old: false };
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

test('beautiful combos bump rarity', () => {
  let bumped = false;
  for (let seed = 0; seed < 4000 && !bumped; seed++) {
    const rng = mulberry32(seed);
    const rolls = randomRolls(rng);
    // Force straight digits: 0.1 0.2 0.3 → digits 1,2,0? digit(i)=floor(i*10)%10 → 1,2,3
    rolls.digit1 = 0.1;
    rolls.digit2 = 0.2;
    rolls.digit3 = 0.3;
    const plate = generatePlate(0, rolls);
    assert.equal(plate.chars[1] === '1' && plate.chars[2] === '2' && plate.chars[3] === '3', true);
    // Without the bump this roll's rarity would be whatever, with straight it's >= uncommon
    // (bump applies unless already legendary)
    if (plate.rarity !== 'common') bumped = plate.modifiers.straight;
    assert.equal(plate.modifiers.straight, true);
    bumped = bumped || plate.rarity !== 'common';
  }
  assert.ok(bumped, 'straight plates should bump rarity at least once');
});

test('plain combos never roll above common', () => {
  let found = 0;
  for (let seed = 0; seed < 8000 && found < 50; seed++) {
    const p = generatePlate(0, randomRolls(mulberry32(seed)));
    const m = p.modifiers;
    const plain = !m.doubleLetters && !m.twoDigits && !m.threeDigits && !m.palindrome && !m.straight;
    if (plain) {
      found++;
      assert.equal(p.rarity, 'common', `${p.chars} rolled ${p.rarity} without any feature`);
    }
  }
  assert.ok(found > 0, 'expected at least one plain plate in 8000 rolls');
});

test('legendary and secret are pattern-based', () => {
  // А111АА — legendary
  const rolls = randomRolls(mulberry32(9));
  rolls.letter1 = 0;
  rolls.letter2 = 0;
  rolls.letter3 = 0;
  rolls.digit1 = 0.1;
  rolls.digit2 = 0.1;
  rolls.digit3 = 0.1;
  const plate = generatePlate(0, rolls);
  assert.equal(plate.chars, 'A111AA');
  assert.equal(plate.rarity, 'legendary');
  assert.ok(plate.price >= RARITIES.legendary.basePrice * 0.3);

  // О000ОО — secret (О looks like 0)
  const o = randomRolls(mulberry32(9));
  o.letter1 = 0.5;
  o.letter2 = 0.5;
  o.letter3 = 0.5;
  o.digit1 = 0.04;
  o.digit2 = 0.04;
  o.digit3 = 0.04;
  const secretPlate = generatePlate(0, o);
  assert.equal(secretPlate.chars, 'O000OO');
  assert.equal(secretPlate.rarity, 'secret');

  // В888ВВ — secret (В looks like 8)
  const b = randomRolls(mulberry32(9));
  b.letter1 = 1 / 12;
  b.letter2 = 1 / 12;
  b.letter3 = 1 / 12;
  b.digit1 = 0.85;
  b.digit2 = 0.85;
  b.digit3 = 0.85;
  const secretB = generatePlate(0, b);
  assert.equal(secretB.chars, 'B888BB');
  assert.equal(secretB.rarity, 'secret');

  // Rolled legendary without the pattern downgrades to mythic
  let checked = 0;
  for (let seed = 0; seed < 30000 && checked < 300; seed++) {
    const p = generatePlate(0, randomRolls(mulberry32(seed)));
    const sameLetters = p.chars[0] === p.chars[4] && p.chars[4] === p.chars[5];
    const sameDigits = p.chars[1] === p.chars[2] && p.chars[2] === p.chars[3];
    if (sameLetters && sameDigits) {
      checked++;
      assert.ok(
        p.rarity === 'legendary' || p.rarity === 'secret',
        `${p.chars} pattern got ${p.rarity}`,
      );
    } else {
      assert.notEqual(p.rarity, 'legendary', `${p.chars} rolled legendary without pattern`);
      assert.notEqual(p.rarity, 'secret', `${p.chars} rolled secret without lookalike`);
    }
  }
  assert.ok(checked > 0, 'expected at least one pattern plate in 30000 rolls');
});

test('computeStats aggregates purchases', () => {
  const stats = computeStats(['speed_1', 'speed_2', 'luck_1', 'luck_2', 'slot_1', 'multi_x2']);
  assert.equal(stats.cooldownMs, Math.round(BASE_COOLDOWN_MS * 0.95 * 0.95));
  assert.equal(stats.luck, 0.6);
  assert.equal(stats.maxSpins, 2);
  assert.equal(stats.slots, 3);
});

test('upgrade tree requires previous node', () => {
  assert.equal(canBuyNode([], 'speed_1'), true);
  assert.equal(canBuyNode([], 'speed_2'), false);
  assert.equal(canBuyNode(['speed_1'], 'speed_2'), true);
  assert.equal(canBuyNode(['speed_1'], 'speed_1'), false);
  assert.equal(canBuyNode([], 'multi_x2'), true);
  assert.equal(canBuyNode([], 'multi_x3'), false);
  assert.equal(canBuyNode(['multi_x2'], 'multi_x3'), true);
  assert.equal(canBuyNode(['multi_x2'], 'multi_x2'), false);
});

test('economy constants', () => {
  assert.equal(START_BALANCE, 50000);
  assert.equal(SPIN_COST, 2500);
  assert.equal(plateIncomePerHour(10000), 50000);
  assert.equal(Object.keys(MODIFIER_LABELS).length, 6);
});

test('daily rewards: first claim starts at day 1', () => {
  assert.equal(dailyDayToClaim(null, '2026-01-10', 0), 1);
  // skipped days reset the cycle
  assert.equal(dailyDayToClaim('2026-01-08', '2026-01-10', 5), 1);
});

test('daily rewards: consecutive day continues the streak', () => {
  assert.equal(dailyDayToClaim('2026-01-09', '2026-01-10', 3), 4);
  // day 7 done yesterday → cycle starts over at day 1
  assert.equal(dailyDayToClaim('2026-01-09', '2026-01-10', 7), 1);
});

test('daily rewards: already claimed today', () => {
  assert.equal(dailyDayToClaim('2026-01-10', '2026-01-10', 3), null);
});

test('daily rewards: state resets reported streak on cycle restart', () => {
  const s = dailyStateFor(Date.parse('2026-01-08T12:00:00Z'), Date.parse('2026-01-10T12:00:00Z'), 5);
  assert.deepEqual(s, { streak: 0, claimedToday: false, day: 1, reward: 10000 });
  const t = dailyStateFor(Date.parse('2026-01-10T08:00:00Z'), Date.parse('2026-01-10T12:00:00Z'), 3);
  assert.deepEqual(t, { streak: 3, claimedToday: true, day: null, reward: null });
});
