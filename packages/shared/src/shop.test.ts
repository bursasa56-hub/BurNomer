import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeStats } from './upgrades';
import { generatePlate, randomRolls, type GeneratedPlate } from './plate';
import { RARITY_ORDER } from './rarity';
import {
  SHOP_ITEMS,
  SHOP_CATALOG,
  effectiveStats,
  moneyMultiplier,
  canActivate,
  activeBuffs,
  generateGuaranteedPlate,
  guaranteeRarityOf,
  FAST_SPIN_COOLDOWN_MS,
  luckRolls,
  bestOfPlates,
  rollBestPlate,
  WHEEL_ITEMS,
  WHEEL_PRICE_STARS,
  rollWheelItem,
  type ActiveBuff,
  type OwnedItem,
  type ShopItemId,
} from './shop';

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

const MIN = 60_000;
const NOW = 1_000_000_000;

function timedBuff(itemId: ShopItemId, durationMs: number, now = NOW): ActiveBuff {
  return { itemId, category: SHOP_ITEMS[itemId].category, value: SHOP_ITEMS[itemId].value, expiresAt: now + durationMs };
}

function guaranteeBuff(itemId: ShopItemId): ActiveBuff {
  return { itemId, category: 'guarantee', value: 1, expiresAt: null };
}

test('shop catalog: prices, durations and categories match the spec', () => {
  const ids = Object.keys(SHOP_ITEMS) as ShopItemId[];
  assert.deepEqual([...ids].sort(), [
    'guarantee_epic',
    'guarantee_legendary',
    'guarantee_mythic',
    'luck_x10',
    'luck_x2',
    'luck_x5',
    'money_10',
    'money_15',
    'money_5',
    'speed_10',
    'speed_15',
    'speed_5',
    'wheel_spin',
  ]);

  // Luck potions: ×2/×5/×10 for 15 minutes
  assert.equal(SHOP_ITEMS.luck_x2.priceStars, 50);
  assert.equal(SHOP_ITEMS.luck_x5.priceStars, 150);
  assert.equal(SHOP_ITEMS.luck_x10.priceStars, 300);
  assert.equal(SHOP_ITEMS.luck_x2.durationMs, 15 * MIN);
  assert.equal(SHOP_ITEMS.luck_x2.value, 2);
  assert.equal(SHOP_ITEMS.luck_x5.value, 5);
  assert.equal(SHOP_ITEMS.luck_x10.value, 10);

  // Fast spin: 5/10/15 minutes for 20/35/50 stars
  assert.equal(SHOP_ITEMS.speed_5.priceStars, 40);
  assert.equal(SHOP_ITEMS.speed_10.priceStars, 70);
  assert.equal(SHOP_ITEMS.speed_15.priceStars, 100);
  assert.equal(SHOP_ITEMS.speed_5.durationMs, 5 * MIN);
  assert.equal(SHOP_ITEMS.speed_10.durationMs, 10 * MIN);
  assert.equal(SHOP_ITEMS.speed_15.durationMs, 15 * MIN);

  // Money ×2: 5/10/15 minutes for 25/50/100 stars
  assert.equal(SHOP_ITEMS.money_5.priceStars, 50);
  assert.equal(SHOP_ITEMS.money_10.priceStars, 100);
  assert.equal(SHOP_ITEMS.money_15.priceStars, 200);
  assert.equal(SHOP_ITEMS.money_5.durationMs, 5 * MIN);
  assert.equal(SHOP_ITEMS.money_15.value, 2);

  // Guaranteed numbers
  assert.equal(SHOP_ITEMS.guarantee_epic.priceStars, 125);
  assert.equal(SHOP_ITEMS.guarantee_mythic.priceStars, 250);
  assert.equal(SHOP_ITEMS.guarantee_epic.durationMs, null);
  assert.equal(SHOP_ITEMS.guarantee_epic.category, 'guarantee');

  // Catalog is the ordered display list over the same items — promo-only
  // items (гарантированная легендарка, прокрутка колеса) are never sold for stars
  assert.equal(SHOP_CATALOG.length, ids.length - 2);
  assert.ok(!SHOP_CATALOG.some((item) => item.id === 'guarantee_legendary'));
  assert.ok(!SHOP_CATALOG.some((item) => item.id === 'wheel_spin'));
  for (const item of SHOP_CATALOG) assert.equal(SHOP_ITEMS[item.id], item);
});

test('luck starts at 1 so potions work without upgrades', () => {
  // no upgrades: base luck is LUCK_BASE = 1, ×10 potion gives 10
  assert.equal(effectiveStats(computeStats([]), [timedBuff('luck_x10', 15 * MIN)], NOW).luck, 10);
  assert.equal(effectiveStats(computeStats([]), [], NOW).luck, 1);
});

test('luck buff multiplies the whole luck stat', () => {
  const base = computeStats(['luck_1', 'luck_2']); // upgrade luck 0.6 → total 1.6
  const buffs = [timedBuff('luck_x5', 15 * MIN)];
  const buffed = effectiveStats(base, buffs, NOW);
  assert.equal(buffed.luck, 8); // (1 + 0.6) × 5
  // without buffs: upgrades + LUCK_BASE
  const clean = effectiveStats(base, [], NOW);
  assert.equal(clean.luck, 1.6);
  assert.equal(clean.cooldownMs, base.cooldownMs);
  assert.equal(clean.slots, base.slots);
});

test('luckRolls: luck grants extra generation attempts (floor, min 1, cap 50)', () => {
  assert.equal(luckRolls(0), 1);
  assert.equal(luckRolls(1), 1); // base luck — single roll, base game unchanged
  assert.equal(luckRolls(1.9), 1);
  assert.equal(luckRolls(2), 2);
  assert.equal(luckRolls(2.4), 2);
  assert.equal(luckRolls(10), 10); // ×10 potion from scratch
  assert.equal(luckRolls(34), 34); // max upgrades + ×10 potion
  assert.equal(luckRolls(100), 50); // safety cap
});

test('bestOfPlates keeps the rarest plate, ties break by price', () => {
  const rolls = () => randomRolls(mulberry32(7));
  const common = generatePlate(0, rolls());
  let epic!: GeneratedPlate;
  let mythic!: GeneratedPlate;
  for (let seed = 0; seed < 100000 && (!epic || !mythic); seed++) {
    const p = generatePlate(0, randomRolls(mulberry32(seed)));
    if (!epic && p.rarity === 'epic') epic = p;
    if (!mythic && p.rarity === 'mythic') mythic = p;
  }
  assert.ok(epic && mythic, 'seeded rolls must contain epic and mythic');
  assert.equal(bestOfPlates([common, epic]).rarity, 'epic');
  assert.equal(bestOfPlates([epic, common, mythic]).rarity, 'mythic');
  const best = bestOfPlates([common, epic]);
  // same rarity → the pricier one wins
  const cheap = generatePlate(0, rolls());
  const pricey = { ...cheap, price: cheap.price + 9999 };
  assert.equal(bestOfPlates([cheap, pricey]), pricey);
});

test('rollBestPlate with high luck can only improve rarity odds', () => {
  // ×10 potion (luck 10) → 10 attempts; over 400 spins epic+ should drop often
  let epicPlus = 0;
  const N = 400;
  for (let i = 0; i < N; i++) {
    const p = rollBestPlate(10, mulberry32(i + 1));
    const idx = RARITY_ORDER.indexOf(p.rarity);
    if (idx >= RARITY_ORDER.indexOf('epic')) epicPlus++;
  }
  // single roll epic+ ≈ 1.2%; with 10 rolls ≈ 11% — expect well above single
  assert.ok(epicPlus > N * 0.05, `epic+ dropped ${epicPlus}/${N}`);
});

test('rollBestPlate with base luck behaves like a single roll + the uncommon/rare second chance', () => {
  const a = rollBestPlate(1, mulberry32(11));
  // реплицируем ожидаемую логику на ТОМ ЖЕ зерне: бросок; если выпал
  // обычный — второй шанс заменяет его на необычный/редкий
  const rng2 = mulberry32(11);
  let expected = generatePlate(1, randomRolls(rng2));
  if (expected.rarity === 'common') {
    const second = generatePlate(1, randomRolls(rng2));
    if (second.rarity === 'uncommon' || second.rarity === 'rare') expected = second;
  }
  assert.deepEqual(a, expected);
});

test('speed buff drops the cooldown to 1 second', () => {
  const base = computeStats(['speed_1', 'speed_2']);
  const buffs = [timedBuff('speed_10', 10 * MIN)];
  const buffed = effectiveStats(base, buffs, NOW);
  assert.equal(buffed.cooldownMs, FAST_SPIN_COOLDOWN_MS);
  assert.equal(FAST_SPIN_COOLDOWN_MS, 1000);
  // luck keeps its base (no luck upgrades → LUCK_BASE), slots/spins untouched
  assert.equal(buffed.luck, 1);
  assert.equal(buffed.slots, base.slots);
  assert.equal(buffed.maxSpins, base.maxSpins);
});

test('money multiplier is 2 while a money buff is active', () => {
  assert.equal(moneyMultiplier([timedBuff('money_5', 5 * MIN)], NOW), 2);
  assert.equal(moneyMultiplier([], NOW), 1);
  // non-money buffs do not change it
  assert.equal(moneyMultiplier([timedBuff('luck_x2', 15 * MIN), timedBuff('speed_5', 5 * MIN)], NOW), 1);
});

test('expired buffs are ignored everywhere', () => {
  const expired = { itemId: 'luck_x10' as ShopItemId, category: 'luck' as const, value: 10, expiresAt: NOW - 1 };
  const base = computeStats([]);
  // luck falls back to LUCK_BASE, not the buffed ×10
  assert.equal(effectiveStats(base, [expired], NOW).luck, 1);
  assert.equal(moneyMultiplier([expired], NOW), 1);
  assert.deepEqual(activeBuffs([expired], NOW), []);
  // guarantee buffs never expire by time
  assert.deepEqual(activeBuffs([guaranteeBuff('guarantee_epic')], NOW).length, 1);
});

test('canActivate: checks ownership, category locks and expiry', () => {
  const items: OwnedItem[] = [{ itemId: 'luck_x5', qty: 1 }, { itemId: 'guarantee_epic', qty: 2 }];
  const luckActive = [timedBuff('luck_x2', 15 * MIN)];

  assert.deepEqual(canActivate(items, [], 'luck_x5', NOW), { ok: true });
  // same category is locked while a buff runs
  assert.equal((canActivate(items, luckActive, 'luck_x5', NOW) as { ok: false }).ok, false);
  // different category is fine
  assert.deepEqual(canActivate(items, luckActive, 'guarantee_epic', NOW), { ok: true });
  // expired buff does not block
  const expiredLuck = [{ itemId: 'luck_x2' as ShopItemId, category: 'luck' as const, value: 2, expiresAt: NOW - 1 }];
  assert.deepEqual(canActivate(items, expiredLuck, 'luck_x5', NOW), { ok: true });
  // unknown / not owned
  assert.equal((canActivate(items, [], 'speed_5', NOW) as { ok: false }).ok, false);
  assert.equal((canActivate([{ itemId: 'luck_x5', qty: 0 }], [], 'luck_x5', NOW) as { ok: false }).ok, false);
  // any active guarantee blocks another guarantee
  assert.equal(
    (canActivate(items, [guaranteeBuff('guarantee_mythic')], 'guarantee_epic', NOW) as { ok: false }).ok,
    false,
  );
});

test('guarantee rarity mapping', () => {
  assert.equal(guaranteeRarityOf('guarantee_epic'), 'epic');
  assert.equal(guaranteeRarityOf('guarantee_mythic'), 'mythic');
  assert.equal(guaranteeRarityOf('guarantee_legendary'), 'legendary');
  assert.equal(guaranteeRarityOf('luck_x2'), null);
});

test('generateGuaranteedPlate always lands on the requested rarity', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const epic = generateGuaranteedPlate('epic', 0, mulberry32(seed));
    assert.equal(epic.rarity, 'epic', `seed ${seed}: ${epic.chars} got ${epic.rarity}`);
    assert.match(epic.chars, /^[ABEKMHOPCTYX]\d{3}[ABEKMHOPCTYX]{2}$/);

    const mythic = generateGuaranteedPlate('mythic', 0, mulberry32(seed * 7919));
    assert.equal(mythic.rarity, 'mythic', `seed ${seed}: ${mythic.chars} got ${mythic.rarity}`);

    // legendary is rare (≈1:6448) — fewer seeds keep the suite fast
    if (seed <= 12) {
      const legendary = generateGuaranteedPlate('legendary', 0, mulberry32(seed * 104729));
      assert.equal(legendary.rarity, 'legendary', `seed ${seed}: ${legendary.chars} got ${legendary.rarity}`);
    }
  }
});

test('generateGuaranteedPlate is deterministic for the same rng seed', () => {
  const a = generateGuaranteedPlate('epic', 0.6, mulberry32(42));
  const b = generateGuaranteedPlate('epic', 0.6, mulberry32(42));
  assert.deepEqual(a, b);
});

test('wheel of fortune: shop buffs only, house edge in the owner favor', () => {
  // every slice is a real shop-catalog buff (promo-only items never drop)
  for (const w of WHEEL_ITEMS) {
    assert.ok(SHOP_ITEMS[w.itemId], 'unknown wheel item: ' + w.itemId);
    assert.ok(SHOP_CATALOG.some((i) => i.id === w.itemId), 'wheel item not in catalog: ' + w.itemId);
    assert.ok(w.weight > 0);
  }
  // expected value is well below the spin price — the house wins long-term
  const total = WHEEL_ITEMS.reduce((s, w) => s + w.weight, 0);
  const ev = WHEEL_ITEMS.reduce((s, w) => s + w.weight * SHOP_ITEMS[w.itemId].priceStars, 0) / total;
  assert.ok(ev >= WHEEL_PRICE_STARS * 0.6, 'EV too low: ' + ev);
  assert.ok(ev < WHEEL_PRICE_STARS * 0.8, 'EV too high: ' + ev);
  // expensive buffs are the rarest slices
  const sorted = [...WHEEL_ITEMS].sort((a, b) => b.weight - a.weight);
  assert.equal(sorted[0]!.itemId, 'speed_5');
  assert.equal(sorted[sorted.length - 1]!.itemId, 'guarantee_mythic');
  // weighted roll returns only wheel items
  for (let i = 0; i < 200; i++) {
    const id = rollWheelItem();
    assert.ok(WHEEL_ITEMS.some((w) => w.itemId === id), 'rolled non-wheel item: ' + id);
  }
});
