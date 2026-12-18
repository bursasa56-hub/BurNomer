import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const mod = await import('./discounts.js');

test('upsert replaces the previous discount for the same target', () => {
  assert.ok(mod.upsertDiscount('item:luck_x2', 50, null).ok);
  assert.ok(mod.upsertDiscount('item:luck_x2', 20, Date.now() + 3_600_000).ok);
  const list = mod.listAdminDiscounts();
  assert.equal(list.length, 1);
  assert.equal(list[0]!.percent, 20);
});

test('expired discounts are not active; percent validated 1..99', () => {
  // tests share one in-memory db: drop leftovers from the previous test
  for (const d of mod.listAdminDiscounts()) mod.deleteDiscount(d.id);
  assert.ok(mod.upsertDiscount('wheel', 10, Date.now() - 1).ok);
  assert.equal(mod.discountPercentFor('wheel'), 0);
  assert.equal(mod.activeDiscounts().length, 0);
  assert.equal(mod.upsertDiscount('wheel', 0, null).ok, false);
  assert.equal(mod.upsertDiscount('wheel', 100, null).ok, false);
});

test('delete removes the row', () => {
  assert.ok(mod.upsertDiscount('pass', 15, null).ok);
  const row = mod.listAdminDiscounts().find((d) => d.target === 'pass')!;
  assert.ok(mod.deleteDiscount(row.id).ok);
  assert.equal(mod.discountPercentFor('pass'), 0);
});
