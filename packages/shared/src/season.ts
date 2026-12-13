import type { ShopItem, ShopItemId } from './shop';

/** Season shop items that keep their base price (owner's decision):
 *  guaranteed epics/mythics and the ×10 luck potion */
const SEASON_BASE_PRICE_ITEMS: ReadonlySet<ShopItemId> = new Set([
  'guarantee_epic',
  'guarantee_mythic',
  'luck_x10',
]);

/** Season shop price: ×1.5 rounded up for everything except the exceptions */
export function seasonPriceStars(item: ShopItem): number {
  return SEASON_BASE_PRICE_ITEMS.has(item.id) ? item.priceStars : Math.ceil(item.priceStars * 1.5);
}

export interface SeasonTopRow {
  balance: number;
  balanceUpdatedAt: number;
  userId: number;
}

/** Season top ordering: more money wins; ties → who reached the balance
 *  earlier; then by id for full determinism */
export function seasonTopCompare(a: SeasonTopRow, b: SeasonTopRow): number {
  if (a.balance !== b.balance) return b.balance - a.balance;
  if (a.balanceUpdatedAt !== b.balanceUpdatedAt) return a.balanceUpdatedAt - b.balanceUpdatedAt;
  return a.userId - b.userId;
}
