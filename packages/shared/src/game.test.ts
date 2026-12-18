import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RARITIES, RARITY_ORDER } from './rarity';
import { generatePlate, computePrice, detectModifiers, randomRolls, REGIONS, MODIFIER_LABELS, comboRarity, toCyrillic } from './plate';
import { PLATE_LETTERS } from './plate';
import { blatDecodeText, blatSeries, showBlatDecode } from './series';
import { PRICE_RANGES } from './plate';
import { computeStats, canBuyNode, plateIncomePerHour, BASE_COOLDOWN_MS } from './upgrades';
import { dailyDayToClaim, dailyStateFor } from './daily';
import { START_BALANCE, SPIN_COST, FREE_SPIN_INTERVAL_MS, freeSpinWaitMs } from './economy';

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
  // 1500 * 1.5 * 1.3 * 0.75 = 2194 — но коридор обычных зажимает до 2000
  assert.equal(computePrice('common', mods, 1, 1), 1504);
  const none = { doubleLetters: false, twoDigits: false, threeDigits: false, palindrome: false, straight: false, old: false };
  assert.equal(computePrice('common', none, 0.5, 1), 615);
});

test('prices scale linearly inside per-rarity corridors', () => {
  const triple = { doubleLetters: false, twoDigits: false, threeDigits: true, palindrome: false, straight: false, old: false };
  const triplePair = { ...triple, doubleLetters: true };
  const none = { doubleLetters: false, twoDigits: false, threeDigits: false, palindrome: false, straight: false, old: false };
  const inRange = (p: number, rarity: keyof typeof PRICE_RANGES): void => {
    const { min, max } = PRICE_RANGES[rarity];
    assert.ok(p >= min && p <= max, `${rarity} price ${p} outside [${min}, ${max}]`);
  };

  // обычные: до 2000, даже с регионом ×2
  assert.equal(computePrice('common', none, 1, 2), 2000, 'raw == hi → потолок');
  assert.equal(computePrice('common', none, 0.5, 1), 615);
  const modsOld = { ...none, old: true, doubleLetters: true, twoDigits: true };
  assert.equal(computePrice('common', modsOld, 1, 1), 1504);
  // необычные: 2250–5000 (потолок — пара букв ×1.5)
  const pair = { ...none, twoDigits: true };
  const dpair = { ...none, doubleLetters: true };
  assert.equal(computePrice('uncommon', dpair, 1, 2), 5000, 'raw == hi → потолок');
  inRange(computePrice('uncommon', pair, 0.5, 1), 'uncommon');
  inRange(computePrice('uncommon', pair, 0.75, 1.1), 'uncommon');
  // редкие: 5000–10000
  const mirror = { ...none, palindrome: true };
  assert.equal(computePrice('rare', mirror, 1, 2), 10000, 'raw == hi → потолок');
  inRange(computePrice('rare', mirror, 0.5, 1), 'rare');
  inRange(computePrice('rare', mirror, 0.75, 1.1), 'rare');
  // эпические: 25000–50000
  assert.equal(computePrice('epic', triple, 1, 2), 50000, 'raw == hi → потолок');
  inRange(computePrice('epic', triple, 0.5, 1), 'epic');
  inRange(computePrice('epic', triple, 0.75, 1.1), 'epic');
  // мифические: 75000–180000
  assert.equal(computePrice('mythic', triplePair, 1, 2), 180000, 'raw == hi → потолок');
  inRange(computePrice('mythic', triple, 0.5, 1), 'mythic');
  inRange(computePrice('mythic', triplePair, 0.75, 1.1), 'mythic');
  // легендарные: 300000–600000
  assert.equal(computePrice('legendary', triplePair, 1, 2), 600000, 'raw == hi → потолок');
  inRange(computePrice('legendary', triple, 0.5, 1), 'legendary');
  inRange(computePrice('legendary', triple, 0.75, 1.1), 'legendary');
  // секрет: ~5 000 000
  assert.equal(computePrice('secret', triplePair, 1, 2), 6000000, 'raw == hi → потолок');
  inRange(computePrice('secret', triplePair, 0.5, 1), 'secret');
  inRange(computePrice('secret', triplePair, 0.75, 1.1), 'secret');

  // чем выше качество/интереснее комбинация — тем цена ближе к потолку
  const low = computePrice('epic', triple, 0.5, 1);
  const high = computePrice('epic', triple, 1, 1);
  assert.ok(high > low, 'quality must raise the price inside the corridor');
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
  assert.equal(comboRarity('K555KM'), 'epic');
  assert.equal(comboRarity('K777KM'), 'epic', 'три семёрки без серии и пары букв — эпик');
  // Identical digits + pair of letters, or the reverse → mythic
  assert.equal(comboRarity('M444KK'), 'mythic');
  assert.equal(comboRarity('K747KK'), 'mythic');
  // Identical letters AND identical digits → legendary
  assert.equal(comboRarity('A111AA'), 'legendary');
  assert.equal(comboRarity('K888KK'), 'legendary');
  // Три одинаковые цифры + блатная спецсерия (АМР / ЕКХ / ВОР) → legendary
  assert.equal(comboRarity('E555KX'), 'legendary');
  assert.equal(comboRarity('E777KX'), 'legendary');
  assert.equal(comboRarity('A777MP'), 'legendary');
  assert.equal(comboRarity('B333OP'), 'legendary', 'ВОР + три одинаковые');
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

  // Rolled legendary is legitimate for: identical letters+digits, or three
  // identical digits + a «блатная» серия — everything else downgrades
  let checked = 0;
  let sevens = 0;
  for (let seed = 0; seed < 30000 && checked < 300; seed++) {
    const p = generatePlate(0, randomRolls(mulberry32(seed)));
    const sameLetters = p.chars[0] === p.chars[4] && p.chars[4] === p.chars[5];
    const sameDigits = p.chars[1] === p.chars[2] && p.chars[2] === p.chars[3];
    const threeSevens = p.chars[1] === '7' && p.chars[2] === '7' && p.chars[3] === '7';
    const series = blatSeries(p.chars) !== null;
    if (threeSevens) sevens++;
    if (sameLetters && sameDigits) {
      checked++;
      assert.ok(
        p.rarity === 'legendary' || p.rarity === 'secret',
        `${p.chars} pattern got ${p.rarity}`,
      );
    } else if (sameDigits && series) {
      assert.equal(p.rarity, 'legendary', `${p.chars} must be legendary`);
    } else {
      assert.notEqual(p.rarity, 'legendary', `${p.chars} rolled legendary without pattern`);
      assert.notEqual(p.rarity, 'secret', `${p.chars} rolled secret without lookalike`);
    }
  }
  assert.ok(checked > 0, 'expected at least one pattern plate in 30000 rolls');
  assert.ok(sevens > 0, 'expected at least one 777 plate in 30000 rolls');
});

test('blat series and identical-digits decodes', () => {
  // Known series decode with folk meaning + org
  const ekx = blatDecodeText('E777KX', '77');
  assert.ok(ekx?.includes('ЕКХ'), 'cyrillic series title');
  assert.ok(ekx?.includes('Еду Как Хочу'));
  assert.ok(ekx?.includes('ФСО'));
  // Moscow-bound series warn on a foreign region
  const ekx95 = blatDecodeText('E777KX', '95');
  assert.ok(ekx95?.includes('для московских кодов'), 'region nuance note');
  const ekx77 = blatDecodeText('E777KX', '77');
  assert.ok(!ekx77?.includes('для московских кодов'));

  // Three identical digits without a known series — per-letter decode
  const a777bx = blatDecodeText('A777BX', '23');
  assert.ok(a777bx?.includes('Авторитет'));
  assert.ok(a777bx?.includes('Хочу'));
  assert.ok(a777bx?.includes('777'));

  // No decode for an ordinary plate
  assert.equal(blatDecodeText('T287KY', '77'), null);
  assert.equal(blatDecodeText('A123BX', '23'), null);

  // Show rule: three identical digits (unless all letters are the same) or a
  // known series (АМР / ЕКХ / ВОР) on mythic+
  assert.equal(showBlatDecode('A777BX', 'epic'), true, '777 без серии — построчная расшифровка');
  assert.equal(showBlatDecode('A111AA', 'legendary'), false, 'А111АА не нуждается в построчной расшифровке');
  assert.equal(showBlatDecode('E123KX', 'common'), false, 'серия без трёх одинаковых цифр — не показываем');
  assert.equal(showBlatDecode('E555KX', 'legendary'), true, 'серия + три одинаковые — легендарка с расшифровкой');
  assert.equal(showBlatDecode('X555XX', 'legendary'), false, 'ХХХ больше не серия — без расшифровки');

  // BOP = кириллическое «ВОР»
  const bop = blatDecodeText('B333OP', '23');
  assert.ok(bop?.includes('ВОР'));
  assert.ok(bop?.includes('Вор'));
  assert.equal(showBlatDecode('B333OP', 'legendary'), true);
  assert.equal(showBlatDecode('B123OP', 'common'), false);
});

test('computeStats aggregates purchases', () => {
  const stats = computeStats(['speed_1', 'speed_2', 'luck_1', 'luck_2', 'slot_1', 'multi_x2']);
  assert.equal(stats.cooldownMs, 8500); // 10000 − 750 × 2
  assert.equal(stats.luck, 0.6);
  assert.equal(stats.maxSpins, 2);
  assert.equal(stats.slots, 3);
});

test('speed upgrades reduce cooldown evenly down to 2.5 s at max', () => {
  assert.equal(computeStats([]).cooldownMs, 10000);
  assert.equal(computeStats(['speed_1']).cooldownMs, 9250);
  assert.equal(computeStats(['speed_1', 'speed_2']).cooldownMs, 8500);
  assert.equal(computeStats(['speed_1', 'speed_2', 'speed_3', 'speed_4', 'speed_5']).cooldownMs, 6250);
  const allSpeed = ['speed_1', 'speed_2', 'speed_3', 'speed_4', 'speed_5', 'speed_6', 'speed_7', 'speed_8', 'speed_9', 'speed_10'];
  assert.equal(computeStats(allSpeed).cooldownMs, 2500);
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
  assert.equal(plateIncomePerHour(10000), 2000);
  assert.equal(Object.keys(MODIFIER_LABELS).length, 6);
});

test('free spin: ready without history, waiting within the 10 min window', () => {
  assert.equal(freeSpinWaitMs(null, 1_000_000), 0);
  const now = Date.now();
  assert.equal(freeSpinWaitMs(now - FREE_SPIN_INTERVAL_MS, now), 0);
  assert.equal(freeSpinWaitMs(now - FREE_SPIN_INTERVAL_MS + 30_000, now), 30_000);
});

test('daily rewards: first claim starts at day 1', () => {
  assert.equal(dailyDayToClaim(null, Date.parse('2026-01-10T12:00:00Z'), 0), 1);
  // missed the 48h window → cycle resets
  assert.equal(
    dailyDayToClaim(Date.parse('2026-01-08T12:00:00Z'), Date.parse('2026-01-10T13:00:00Z'), 5),
    1,
  );
});

test('daily rewards: claim 24h+ after the previous one continues the streak', () => {
  const last = Date.parse('2026-01-09T12:00:00Z');
  assert.equal(dailyDayToClaim(last, last + 25 * 3_600_000, 3), 4);
  // day 7 done → cycle starts over at day 1
  assert.equal(dailyDayToClaim(last, last + 25 * 3_600_000, 7), 1);
});

test('daily rewards: still on the 24h cooldown', () => {
  const last = Date.parse('2026-01-10T12:00:00Z');
  assert.equal(dailyDayToClaim(last, last + 23 * 3_600_000, 3), null);
});

test('daily rewards: state reports the countdown target', () => {
  const last = Date.parse('2026-01-08T12:00:00Z');
  const s = dailyStateFor(last, last + 50 * 3_600_000, 5);
  assert.deepEqual(s, { streak: 0, claimedToday: false, nextClaimAt: null, day: 1, reward: 10000 });
  const t = dailyStateFor(last, last + 3_600_000, 3);
  assert.deepEqual(t, {
    streak: 3,
    claimedToday: true,
    nextClaimAt: last + 24 * 3_600_000,
    day: null,
    reward: null,
  });
});

test('toCyrillic maps plate letters to Cyrillic lookalikes for display', () => {
  assert.equal(toCyrillic('X090MA'), 'Х090МА');
  assert.equal(toCyrillic('A123BA'), 'А123ВА');
  assert.equal(toCyrillic('O000OO'), 'О000ОО');
  assert.equal(toCyrillic('B888BB'), 'В888ВВ');
  // digits are untouched
  assert.equal(toCyrillic('777'), '777');
  // every allowed plate letter has a Cyrillic lookalike
  for (const l of PLATE_LETTERS) assert.notEqual(toCyrillic(l), l, `${l} has no Cyrillic mapping`);
});
