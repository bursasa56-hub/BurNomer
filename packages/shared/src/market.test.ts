import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MARKET_COMMISSION,
  marketPayout,
  filterListings,
  sortListings,
  type MarketListing,
} from './market';

function listing(id: number, over: Partial<MarketListing> = {}): MarketListing {
  return {
    id,
    price: 1000,
    createdAt: id,
    plate: {
      id,
      chars: 'A123BC',
      region: '77',
      rarity: 'common',
      quality: 0.8,
      price: 1500,
      equipped: false,
      incomePerHour: 10,
      createdAt: id,
    },
    seller: { id: 1, username: 'seller', level: 1 },
    ...over,
  };
}

test('market commission: seller receives price minus 10% fee', () => {
  assert.equal(MARKET_COMMISSION, 0.1);
  assert.equal(marketPayout(1000), 900);
  assert.equal(marketPayout(10000), 9000);
});

test('market payout floors instead of rounding up', () => {
  assert.equal(marketPayout(999), 899);
  assert.equal(marketPayout(5), 4);
  assert.equal(marketPayout(1), 0);
});

test('filterListings: by a single rarity', () => {
  const items = [
    listing(1, { plate: { rarity: 'common' } as MarketListing['plate'] }),
    listing(2, { plate: { rarity: 'rare' } as MarketListing['plate'] }),
    listing(3, { plate: { rarity: 'epic' } as MarketListing['plate'] }),
  ];
  const res = filterListings(items, { rarities: ['rare'] });
  assert.deepEqual(res.map((l) => l.id), [2]);
});

test('filterListings: multiple rarities', () => {
  const items = [
    listing(1, { plate: { rarity: 'common' } as MarketListing['plate'] }),
    listing(2, { plate: { rarity: 'rare' } as MarketListing['plate'] }),
    listing(3, { plate: { rarity: 'epic' } as MarketListing['plate'] }),
  ];
  const res = filterListings(items, { rarities: ['common', 'epic'] });
  assert.deepEqual(res.map((l) => l.id), [1, 3]);
});

test('filterListings: price range is inclusive', () => {
  const items = [listing(1, { price: 100 }), listing(2, { price: 500 }), listing(3, { price: 1000 })];
  assert.deepEqual(filterListings(items, { priceMin: 100, priceMax: 1000 }).map((l) => l.id), [1, 2, 3]);
  assert.deepEqual(filterListings(items, { priceMin: 101 }).map((l) => l.id), [2, 3]);
  assert.deepEqual(filterListings(items, { priceMax: 999 }).map((l) => l.id), [1, 2]);
  assert.deepEqual(filterListings(items, { priceMin: 300, priceMax: 600 }).map((l) => l.id), [2]);
});

test('filterListings: combined rarity + price', () => {
  const items = [
    listing(1, { price: 100, plate: { rarity: 'common' } as MarketListing['plate'] }),
    listing(2, { price: 5000, plate: { rarity: 'rare' } as MarketListing['plate'] }),
    listing(3, { price: 9000, plate: { rarity: 'rare' } as MarketListing['plate'] }),
  ];
  const res = filterListings(items, { rarities: ['rare'], priceMax: 5000 });
  assert.deepEqual(res.map((l) => l.id), [2]);
});

test('filterListings: no filters returns everything; unknown rarities are ignored', () => {
  const items = [listing(1), listing(2)];
  assert.equal(filterListings(items, {}).length, 2);
  assert.equal(filterListings(items, { rarities: [] }).length, 2);
  assert.equal(filterListings(items, { rarities: ['mythic'] }).length, 0);
});

test('sortListings: price ascending and descending', () => {
  const items = [listing(1, { price: 500 }), listing(2, { price: 100 }), listing(3, { price: 900 })];
  assert.deepEqual(sortListings(items, 'price_asc').map((l) => l.id), [2, 1, 3]);
  assert.deepEqual(sortListings(items, 'price_desc').map((l) => l.id), [3, 1, 2]);
});

test('sortListings: newest first by listing time', () => {
  const items = [listing(1, { createdAt: 100 }), listing(2, { createdAt: 300 }), listing(3, { createdAt: 200 })];
  assert.deepEqual(sortListings(items, 'newest').map((l) => l.id), [2, 3, 1]);
});

test('sortListings: rarest first, ties broken by higher price', () => {
  const items = [
    listing(1, { price: 500, plate: { rarity: 'rare' } as MarketListing['plate'] }),
    listing(2, { price: 800, plate: { rarity: 'rare' } as MarketListing['plate'] }),
    listing(3, { price: 100, plate: { rarity: 'epic' } as MarketListing['plate'] }),
    listing(4, { price: 1000, plate: { rarity: 'common' } as MarketListing['plate'] }),
  ];
  assert.deepEqual(sortListings(items, 'rarity').map((l) => l.id), [3, 2, 1, 4]);
});
