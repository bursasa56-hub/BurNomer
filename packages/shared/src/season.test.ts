import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHOP_ITEMS } from './shop.js';
import { seasonPriceStars, seasonTopCompare } from './season.js';

test('season shop price: same as the regular shop (no markup)', () => {
  for (const id of ['luck_x2', 'luck_x5', 'speed_5', 'speed_10', 'speed_15', 'money_5', 'money_10', 'money_15', 'guarantee_epic', 'guarantee_mythic', 'luck_x10'] as const) {
    const item = SHOP_ITEMS[id];
    assert.equal(seasonPriceStars(item), item.priceStars, id);
  }
});

test('season top: more balance wins', () => {
  const a = { balance: 100, balanceUpdatedAt: 5, userId: 1 };
  const b = { balance: 200, balanceUpdatedAt: 9, userId: 2 };
  assert.equal(seasonTopCompare(a, b), 100);
});

test('season top: tie → who reached the balance earlier', () => {
  const a = { balance: 100, balanceUpdatedAt: 3, userId: 7 };
  const b = { balance: 100, balanceUpdatedAt: 5, userId: 1 };
  assert.equal(seasonTopCompare(a, b), -2);
});

test('season top: full tie → smaller userId first', () => {
  const a = { balance: 100, balanceUpdatedAt: 5, userId: 9 };
  const b = { balance: 100, balanceUpdatedAt: 5, userId: 2 };
  assert.equal(seasonTopCompare(a, b), 7);
});
