import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BRANCHES,
  MAX_INVENTORY,
  START_INVENTORY,
  UPGRADE_NODES,
  UPGRADE_NODES_BY_BRANCH,
  UPGRADE_NODES_BY_ID,
  canBuyNode,
  computeStats,
  inventoryFree,
} from './upgrades';

const storageIds = UPGRADE_NODES_BY_BRANCH.storage.map((n) => n.id);

test('inventory capacity starts at 5 and grows with every storage node', () => {
  assert.equal(computeStats([]).inventoryCap, START_INVENTORY);
  assert.equal(START_INVENTORY, 5);
  let bought: string[] = [];
  let previous = START_INVENTORY;
  for (const id of storageIds) {
    bought = [...bought, id];
    const cap = computeStats(bought).inventoryCap;
    assert.ok(cap > previous, `${id} must add capacity (${cap} after ${previous})`);
    previous = cap;
  }
});

test('inventory capacity is exactly 100 on the last storage node', () => {
  assert.equal(MAX_INVENTORY, 100);
  assert.equal(computeStats(storageIds).inventoryCap, 100);
  // slots are counted on top of the inventory, the storage branch never touches them
  assert.equal(computeStats(storageIds).slots, 2);
  assert.equal(computeStats(storageIds).maxSpins, 1);
  assert.equal(computeStats(storageIds).cooldownMs, 10000);
});

test('storage branch is a chain: every node requires the previous one', () => {
  assert.equal(canBuyNode([], storageIds[0]!), true);
  assert.equal(canBuyNode([], storageIds[1]!), false);
  assert.equal(canBuyNode([storageIds[0]!], storageIds[1]!), true);
  assert.equal(canBuyNode([storageIds[0]!], storageIds[0]!), false);
  assert.equal(storageIds.length, 10);
});

test('storage branch is listed with the other upgrade branches', () => {
  const branch = BRANCHES.find((b) => b.id === 'storage');
  assert.ok(branch);
  assert.equal(UPGRADE_NODES.filter((n) => n.branch === 'storage').length, 10);
  // each node's subtitle names the capacity it unlocks
  const last = UPGRADE_NODES_BY_ID[storageIds[storageIds.length - 1]!];
  assert.equal(last.effect.type, 'storage');
  assert.match(last.subtitle, /100/);
});

test('inventoryFree: cap minus the plates already lying in the inventory, never negative', () => {
  const stats = computeStats([storageIds[0]!]);
  assert.equal(inventoryFree(stats, 0), stats.inventoryCap);
  assert.equal(inventoryFree(stats, 3), stats.inventoryCap - 3);
  assert.equal(inventoryFree(stats, stats.inventoryCap), 0);
  assert.equal(inventoryFree(stats, stats.inventoryCap + 4), 0);
});
