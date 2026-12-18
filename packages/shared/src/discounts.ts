import { SHOP_CATALOG, WHEEL_PRICE_STARS, type ShopItemId } from './shop';

/** 'item:<ShopItemId>' — a catalog item; 'wheel' — wheel spin; 'pass' — pass premium */
export type DiscountTarget = `item:${ShopItemId}` | 'wheel' | 'pass';

export interface DiscountInfo {
  target: DiscountTarget;
  percent: number;
  /** null = until the admin cancels it */
  endsAt: number | null;
}

export function discountedPrice(baseStars: number, percent: number): number {
  return Math.max(1, Math.round((baseStars * (100 - percent)) / 100));
}

/** Active (not expired) discount for the target, if any */
export function discountFor(list: DiscountInfo[], target: DiscountTarget, now = Date.now()): DiscountInfo | undefined {
  return list.find((d) => d.target === target && (d.endsAt === null || d.endsAt > now));
}

export function priceWithDiscount(baseStars: number, list: DiscountInfo[], target: DiscountTarget, now = Date.now()): number {
  const d = discountFor(list, target, now);
  return d ? discountedPrice(baseStars, d.percent) : baseStars;
}

/** Targets the admin can put a discount on (catalog + wheel + pass) */
export const DISCOUNT_TARGET_OPTIONS: Array<{ target: DiscountTarget; label: string }> = [
  ...SHOP_CATALOG.map((i) => ({ target: `item:${i.id}` as DiscountTarget, label: `${i.icon} ${i.name} · ${i.priceStars}⭐` })),
  { target: 'wheel', label: `🎰 Колесо фортуны · ${WHEEL_PRICE_STARS}⭐` },
  { target: 'pass', label: '🎫 Платный пропуск' },
];

/** Discount row as seen in the admin panel (with its DB id) */
export interface AdminDiscountInfo extends DiscountInfo {
  id: number;
}
