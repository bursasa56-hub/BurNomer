import type { ShopItem } from './shop';

/** Season shop price: SAME as the regular shop (no markup) */
export function seasonPriceStars(item: ShopItem): number {
  return item.priceStars;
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
