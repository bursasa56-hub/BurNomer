import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { UserRow } from './db/index.js';

// Whole file runs on an in-memory DB: must be set before the db module loads
process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const { buyListing, cancelListing, listPlate } = await import('./market.js');

const now = Date.now();
let tgId = 7000;
let plateNo = 0;

function newUser(): UserRow {
  tgId += 1;
  const id = Number(
    db
      .prepare('INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, NULL, 50000, ?, ?)')
      .run(tgId, now, now).lastInsertRowid,
  );
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
}

function addPlate(user: UserRow): number {
  plateNo += 1;
  return Number(
    db
      .prepare(
        `INSERT INTO plates (user_id, chars, region, rarity, quality, price, equipped, created_at)
         VALUES (?, ?, '77', 'common', 1, 1000, 0, ?)`,
      )
      .run(user.id, `B${String(plateNo).padStart(3, '0')}BB`, now).lastInsertRowid,
  );
}

function listingOf(plateId: number): { id: number; status: string } {
  return db.prepare('SELECT id, status FROM market_listings WHERE plate_id = ?').get(plateId) as never;
}

function ownerOf(plateId: number): number {
  return (db.prepare('SELECT user_id FROM plates WHERE id = ?').get(plateId) as { user_id: number }).user_id;
}

test('buying a listing needs a free inventory place', () => {
  const seller = newUser();
  const buyer = newUser();
  const plate = addPlate(seller);
  assert.equal(listPlate(seller, plate, 1000).ok, true);
  const listingId = listingOf(plate).id;

  // buyer's inventory is full
  const mine = [addPlate(buyer), addPlate(buyer), addPlate(buyer), addPlate(buyer), addPlate(buyer)];
  const refused = buyListing(buyer, listingId);
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.match(refused.error, /мест/);
  assert.equal(ownerOf(plate), seller.id);
  assert.equal(listingOf(plate).status, 'active');
  assert.equal(buyer.balance, 50000, 'a refused purchase must not charge');

  // one place freed → the purchase goes through
  db.prepare('DELETE FROM plates WHERE id = ?').run(mine[0]);
  const ok = buyListing(buyer, listingId);
  assert.equal(ok.ok, true);
  assert.equal(ownerOf(plate), buyer.id);
  assert.equal(listingOf(plate).status, 'sold');
});

test('cancelling a listing needs a free place for the plate to return to', () => {
  const seller = newUser();
  const plate = addPlate(seller);
  assert.equal(listPlate(seller, plate, 1000).ok, true);
  const listingId = listingOf(plate).id;

  // while listed the plate takes no place, so the inventory can be filled up
  const mine = [addPlate(seller), addPlate(seller), addPlate(seller), addPlate(seller), addPlate(seller)];
  const refused = cancelListing(seller, listingId);
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.match(refused.error, /мест/);
  assert.equal(listingOf(plate).status, 'active');

  db.prepare('DELETE FROM plates WHERE id = ?').run(mine[0]);
  const ok = cancelListing(seller, listingId);
  assert.equal(ok.ok, true);
  assert.equal(listingOf(plate).status, 'cancelled');
});
