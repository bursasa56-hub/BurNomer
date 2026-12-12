import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RARITIES, RARITY_ORDER } from './rarity';
import { generatePlate, computePrice, detectModifiers, randomRolls, REGIONS, MODIFIER_LABELS, comboRarity } from './plate';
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

test('seven rarity tiers exist', () => {
  assert.equal(RARITY_ORDER.length, 7);
  assert.equal(RARITIES.mythic.name, 'Мифический');
  assert.equal(RARITIES.secret.name, 'Секрет');
  assert.ok(RARITIES.legendary.basePrice > RARITIES.mythic.basePrice);
  assert.ok(RARITIES.secret.basePrice > RARITIES.legendary.basePrice);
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

test('combo rarity follows the pattern ladder', () => {
  // No pattern → common
  assert.equal(comboRarity('T287KY'), 'common');
  assert.equal(comboRarity('M436OX'), 'common');
  // A pair of digits or letters → uncommon
  assert.equal(comboRarity('K744KA'), 'uncommon');
  assert.equal(comboRarity('A224AB'), 'uncommon');
  // Mirror digits (101) or mirror letters (А##ВА) → rare
  assert.equal(comboRarity('B101OB'), 'rare');
  assert.equal(comboRarity('P010PB'), 'rare');
  assert.equal(comboRarity('A123BA'), 'rare');
  // ALL digits identical or ALL letters identical → epic
  assert.equal(comboRarity('B241BB'), 'epic');
  assert.equal(comboRarity('B841BB'), 'epic');
  assert.equal(comboRarity('K777KM'), 'epic');
  // Identical digits + pair of letters, or the reverse → mythic
  assert.equal(comboRarity('M777KK'), 'mythic');
  assert.equal(comboRarity('K747KK'), 'mythic');
  // Identical letters AND identical digits → legendary
  assert.equal(comboRarity('A111AA'), 'legendary');
  assert.equal(comboRarity('K777KK'), 'legendary');
  // Lookalike twins (О↔0, В↔8) → secret
  assert.equal(comboRarity('O000OO'), 'secret');
  assert.equal(comboRarity('B888BB'), 'secret');
});

test('generated plates follow the combo ladder', () => {
  // B241BB-style: all three letters same → epic, never common
  const rolls = randomRolls(mulberry32(9));
  rolls.letter1 = 1 / 12;
  rolls.letter2 = 1 / 12;
  rolls.letter3 = 1 / 12;
  const plate = generatePlate(0, rolls);
  assert.equal(plate.chars[0], 'B');
  assert.equal(plate.chars[4], 'B');
  assert.equal(plate.chars[5], 'B');
  assert.equal(plate.rarity, 'epic');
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
