/** Колесо фортуны: прокрутка за звёзды. Приз выбирается сервером ДО оплаты
 *  и привязывается к подписанному токену — invoice payload ссылается на
 *  токен, и только после успешной оплаты бот выдаёт ровно этот приз */
import { createHmac } from 'node:crypto';
import { WHEEL_PRICE_STARS, WHEEL_SEASON_PRICE_STARS, discountedPrice, rollWheelItem, SHOP_ITEMS, type ShopItemId } from '@burnomer/shared';
import type { UserRow } from './db/index.js';
import { config } from './config.js';
import { discountPercentFor } from './discounts.js';
import { getBot } from './notify.js';

const WHEEL_TOKEN_TTL_MS = 15 * 60_000;

function sig(data: string): string {
  return createHmac('sha256', config.sessionSecret).update(data).digest('hex').slice(0, 20);
}

export function signWheelToken(itemId: ShopItemId, tgId: number, mode: 'main' | 'season'): string {
  const ts = Date.now();
  const base = `${mode}.${itemId}.${tgId}.${ts}`;
  return `${base}.${sig(base)}`;
}

export function verifyWheelToken(token: string): { itemId: ShopItemId; tgId: number; mode: 'main' | 'season' } | null {
  const parts = token.split('.');
  if (parts.length !== 5) return null;
  const [mode, itemId, tgId, ts, s] = parts;
  if (mode !== 'main' && mode !== 'season') return null;
  if (!SHOP_ITEMS[itemId as ShopItemId]) return null;
  if (sig(`${mode}.${itemId}.${tgId}.${ts}`) !== s) return null;
  if (Date.now() - Number(ts) > WHEEL_TOKEN_TTL_MS) return null;
  return { itemId: itemId as ShopItemId, tgId: Number(tgId), mode };
}

/** Roll the prize and build the Stars invoice for it */
export async function createWheelSpin(
  user: UserRow,
  season: boolean,
): Promise<{ url: string | null; itemId: ShopItemId; price: number }> {
  const itemId = rollWheelItem();
  const price = discountedPrice(season ? WHEEL_SEASON_PRICE_STARS : WHEEL_PRICE_STARS, discountPercentFor('wheel'));
  const token = signWheelToken(itemId, user.tg_id, season ? 'season' : 'main');
  const bot = getBot();
  if (!bot) throw new Error('Платежи недоступны');
  const url = await bot.api.createInvoiceLink(
    'Колесо фортуны'.slice(0, 32),
    season
      ? 'Прокрутка колеса: случайный бафф из магазина (инвентарь розыгрыша)'
      : 'Прокрутка колеса: случайный бафф из магазина',
    `${season ? 'swheel' : 'wheel'}:${token}`,
    '',
    'XTR',
    [{ label: 'Колесо фортуны'.slice(0, 32), amount: price }],
  );
  return { url, itemId, price };
}
