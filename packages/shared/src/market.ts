import { RARITY_ORDER, type Rarity } from './rarity';
import type { PublicPlate } from './types';

/** Share of the sale price taken by the market as a fee */
export const MARKET_COMMISSION = 0.1;

/** Money the seller actually receives: price minus the 10% market fee (floored) */
export function marketPayout(price: number): number {
  return Math.floor(price * (1 - MARKET_COMMISSION));
}

export type MarketSort = 'price_asc' | 'price_desc' | 'newest' | 'rarity';

export interface MarketFilters {
  /** Empty/undefined — all rarities */
  rarities?: Rarity[];
  priceMin?: number | null;
  priceMax?: number | null;
  sort?: MarketSort;
}

export interface MarketSeller {
  id: number;
  username: string | null;
  level: number;
}

export interface MarketListing {
  id: number;
  price: number;
  createdAt: number;
  plate: PublicPlate;
  seller: MarketSeller;
}

export interface PlayerSeasonProfile {
  spins: number;
  balance: number;
  collectionValue: number;
  plates: PublicPlate[];
}

export interface PublicPlayerProfile {
  id: number;
  username: string | null;
  level: number;
  spins: number;
  totalSold: number;
  collectionValue: number;
  plates: PublicPlate[];
  /** Stats in the currently running rozgrysh — null when none or no participation */
  season: PlayerSeasonProfile | null;
}

function rarityRank(rarity: string): number {
  const i = RARITY_ORDER.indexOf(rarity as Rarity);
  return i === -1 ? -1 : i;
}

/** Apply rarity/price filters. Price bounds are inclusive */
export function filterListings(items: MarketListing[], filters: MarketFilters): MarketListing[] {
  const rarities = filters.rarities && filters.rarities.length > 0 ? new Set(filters.rarities) : null;
  const min = filters.priceMin ?? null;
  const max = filters.priceMax ?? null;
  return items.filter((l) => {
    if (rarities && !rarities.has(l.plate.rarity as Rarity)) return false;
    if (min !== null && l.price < min) return false;
    if (max !== null && l.price > max) return false;
    return true;
  });
}

/** Sort listings. `rarity` — rarest first, ties broken by higher price */
export function sortListings(items: MarketListing[], sort: MarketSort): MarketListing[] {
  const sorted = [...items];
  switch (sort) {
    case 'price_asc':
      sorted.sort((a, b) => a.price - b.price);
      break;
    case 'price_desc':
      sorted.sort((a, b) => b.price - a.price);
      break;
    case 'rarity':
      sorted.sort((a, b) => {
        const d = rarityRank(b.plate.rarity) - rarityRank(a.plate.rarity);
        return d !== 0 ? d : b.price - a.price;
      });
      break;
    case 'newest':
    default:
      sorted.sort((a, b) => b.createdAt - a.createdAt);
      break;
  }
  return sorted;
}

/** Filters + sort in one step */
export function applyMarketFilters(items: MarketListing[], filters: MarketFilters): MarketListing[] {
  return sortListings(filterListings(items, filters), filters.sort ?? 'newest');
}
