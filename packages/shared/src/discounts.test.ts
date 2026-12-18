import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discountedPrice, priceWithDiscount, discountFor, DISCOUNT_TARGET_OPTIONS } from './discounts';

test('discountedPrice: rounds, never below 1', () => {
  assert.equal(discountedPrice(1000, 50), 500);
  assert.equal(discountedPrice(150, 33), 101);
  assert.equal(discountedPrice(1, 99), 1);
});

test('priceWithDiscount picks the ACTIVE discount for the target', () => {
  const list = [
    { target: 'item:luck_x2' as const, percent: 50, endsAt: null },
    { target: 'wheel' as const, percent: 20, endsAt: Date.now() + 1000 },
    { target: 'wheel' as const, percent: 30, endsAt: Date.now() - 1000 },
  ];
  assert.equal(priceWithDiscount(50, list, 'item:luck_x2'), 25);
  assert.equal(priceWithDiscount(100, list, 'wheel'), 80);
  assert.equal(priceWithDiscount(100, list, 'pass'), 100);
});

test('discountFor returns undefined for expired; target options include wheel and pass', () => {
  assert.equal(discountFor([{ target: 'pass', percent: 10, endsAt: Date.now() - 1 }], 'pass'), undefined);
  assert.ok(DISCOUNT_TARGET_OPTIONS.some((o) => o.target === 'wheel'));
  assert.ok(DISCOUNT_TARGET_OPTIONS.some((o) => o.target === 'pass'));
});
