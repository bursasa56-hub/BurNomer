import type { PlayerStats } from './upgrades';
import { BLAT_SERIES, generatePlate, randomRolls, type GeneratedPlate, type RollSource } from './plate';
import { RARITY_ORDER, type Rarity } from './rarity';

/** Categories of paid buffs. Within one category only a single buff can run */
export type BuffCategory = 'luck' | 'speed' | 'money' | 'guarantee' | 'wheel';

export type ShopItemId =
  | 'luck_x2'
  | 'luck_x5'
  | 'luck_x10'
  | 'speed_5'
  | 'speed_10'
  | 'speed_15'
  | 'money_5'
  | 'money_10'
  | 'money_15'
  | 'guarantee_epic'
  | 'guarantee_mythic'
  | 'guarantee_legendary'
  | 'wheel_spin';

export interface ShopItem {
  id: ShopItemId;
  category: BuffCategory;
  name: string;
  description: string;
  icon: string;
  /** Price in Telegram stars */
  priceStars: number;
  /** luck multiplier / money multiplier; 1 when unused */
  value: number;
  /** null — one-shot guarantee buffs that burn on the next spin */
  durationMs: number | null;
}

const MIN = 60_000;

export const SHOP_ITEMS: Record<ShopItemId, ShopItem> = {
  luck_x2: {
    id: 'luck_x2',
    category: 'luck',
    name: 'Зелье удачи ×2',
    description: 'Вся удача ×2 на 15 минут',
    icon: '🍀',
    priceStars: 50,
    value: 2,
    durationMs: 15 * MIN,
  },
  luck_x5: {
    id: 'luck_x5',
    category: 'luck',
    name: 'Зелье удачи ×5',
    description: 'Вся удача ×5 на 15 минут',
    icon: '🍀',
    priceStars: 150,
    value: 5,
    durationMs: 15 * MIN,
  },
  luck_x10: {
    id: 'luck_x10',
    category: 'luck',
    name: 'Зелье удачи ×10',
    description: 'Вся удача ×10 на 15 минут',
    icon: '🍀',
    priceStars: 300,
    value: 10,
    durationMs: 15 * MIN,
  },
  speed_5: {
    id: 'speed_5',
    category: 'speed',
    name: 'Быстрая крутка · 5 мин',
    description: 'Кулдаун 1 секунда на 5 минут',
    icon: '⚡',
    priceStars: 40,
    value: 1,
    durationMs: 5 * MIN,
  },
  speed_10: {
    id: 'speed_10',
    category: 'speed',
    name: 'Быстрая крутка · 10 мин',
    description: 'Кулдаун 1 секунда на 10 минут',
    icon: '⚡',
    priceStars: 70,
    value: 1,
    durationMs: 10 * MIN,
  },
  speed_15: {
    id: 'speed_15',
    category: 'speed',
    name: 'Быстрая крутка · 15 мин',
    description: 'Кулдаун 1 секунда на 15 минут',
    icon: '⚡',
    priceStars: 100,
    value: 1,
    durationMs: 15 * MIN,
  },
  money_5: {
    id: 'money_5',
    category: 'money',
    name: 'Деньги ×2 · 5 мин',
    description: 'Продажа и доход слотов ×2 на 5 минут',
    icon: '💰',
    priceStars: 50,
    value: 2,
    durationMs: 5 * MIN,
  },
  money_10: {
    id: 'money_10',
    category: 'money',
    name: 'Деньги ×2 · 10 мин',
    description: 'Продажа и доход слотов ×2 на 10 минут',
    icon: '💰',
    priceStars: 100,
    value: 2,
    durationMs: 10 * MIN,
  },
  money_15: {
    id: 'money_15',
    category: 'money',
    name: 'Деньги ×2 · 15 мин',
    description: 'Продажа и доход слотов ×2 на 15 минут',
    icon: '💰',
    priceStars: 200,
    value: 2,
    durationMs: 15 * MIN,
  },
  guarantee_epic: {
    id: 'guarantee_epic',
    category: 'guarantee',
    name: 'Гарантированный эпик',
    description: 'Следующая крутка бесплатна и даст эпический номер',
    icon: '🎯',
    priceStars: 125,
    value: 1,
    durationMs: null,
  },
  guarantee_mythic: {
    id: 'guarantee_mythic',
    category: 'guarantee',
    name: 'Гарантированный мифик',
    description: 'Следующая крутка бесплатна и даст мифический номер',
    icon: '🎯',
    priceStars: 250,
    value: 1,
    durationMs: null,
  },
  // Только для промокодов: в звезды не продаётся (нет в SHOP_CATALOG)
  guarantee_legendary: {
    id: 'guarantee_legendary',
    category: 'guarantee',
    name: 'Гарантированная легендарка',
    description: 'Следующая крутка бесплатна и даст легендарный номер',
    icon: '🎯',
    priceStars: 500,
    value: 1,
    durationMs: null,
  },
  // Только для промокодов: в звезды не продаётся (нет в SHOP_CATALOG).
  // Активация в инвентаре даёт бесплатную прокрутку колеса фортуны
  wheel_spin: {
    id: 'wheel_spin',
    category: 'wheel',
    name: 'Прокрутка колеса',
    description: 'Бесплатная прокрутка колеса фортуны — активируй и крути в магазине',
    icon: '🎰',
    priceStars: 100,
    value: 1,
    durationMs: null,
  },
};

/** Display order for the shop screen */
export const SHOP_CATALOG: ShopItem[] = [
  SHOP_ITEMS.luck_x2,
  SHOP_ITEMS.luck_x5,
  SHOP_ITEMS.luck_x10,
  SHOP_ITEMS.speed_5,
  SHOP_ITEMS.speed_10,
  SHOP_ITEMS.speed_15,
  SHOP_ITEMS.money_5,
  SHOP_ITEMS.money_10,
  SHOP_ITEMS.money_15,
  SHOP_ITEMS.guarantee_epic,
  SHOP_ITEMS.guarantee_mythic,
];

/** Cooldown while a speed buff is active */
export const FAST_SPIN_COOLDOWN_MS = 1000;

/* ---------- Колесо фортуны (донат) ---------- */

/** Цена прокрутки в звёздах (в розыгрыше — как в обычном режиме) */
export const WHEEL_PRICE_STARS = 100;
export const WHEEL_SEASON_PRICE_STARS = WHEEL_PRICE_STARS;

/** Сектора колеса: любой бафф из магазина. Веса подобраны так, чтобы
 *  ожидаемая ценность приза была ~75⭐ на 100⭐ прокрутки — колесо
 *  стабильно окупается в сторону владельца (~25% маржи), при этом
 *  дорогие баффы иногда радуют игроков */
export interface WheelSlice {
  itemId: ShopItemId;
  weight: number;
}

export const WHEEL_ITEMS: readonly WheelSlice[] = [
  { itemId: 'speed_5', weight: 30 },
  { itemId: 'luck_x2', weight: 24 },
  { itemId: 'money_5', weight: 20 },
  { itemId: 'speed_10', weight: 14 },
  { itemId: 'money_10', weight: 10 },
  { itemId: 'speed_15', weight: 8 },
  { itemId: 'guarantee_epic', weight: 6 },
  { itemId: 'luck_x5', weight: 5 },
  { itemId: 'money_15', weight: 4 },
  { itemId: 'luck_x10', weight: 2 },
  { itemId: 'guarantee_mythic', weight: 1 },
];

/** Weighted pick of the wheel prize */
export function rollWheelItem(rng: () => number = Math.random): ShopItemId {
  const total = WHEEL_ITEMS.reduce((s, w) => s + w.weight, 0);
  let roll = rng() * total;
  for (const w of WHEEL_ITEMS) {
    roll -= w.weight;
    if (roll < 0) return w.itemId;
  }
  return WHEEL_ITEMS[WHEEL_ITEMS.length - 1]!.itemId;
}

/** Base luck everyone has (×0 quality bonus, 1 generation roll). Potions and
 *  upgrades multiply/add on top of it — so potions work without upgrades */
export const LUCK_BASE = 1;

/** Hard cap on generation attempts per spin (perf safety) */
export const MAX_LUCK_ROLLS = 50;

/** Luck grants extra generation attempts: the best (rarest) of N plates wins.
 *  Base luck 1 → a single roll (base game unchanged); ×10 potion → 10 rolls */
export function luckRolls(luck: number): number {
  return Math.min(MAX_LUCK_ROLLS, Math.max(1, Math.floor(luck)));
}

/** The rarest plate wins; ties (same rarity) break by the higher price */
export function bestOfPlates(plates: GeneratedPlate[]): GeneratedPlate {
  return plates.reduce((best, p) => {
    const bestIdx = RARITY_ORDER.indexOf(best.rarity as Rarity);
    const idx = RARITY_ORDER.indexOf(p.rarity as Rarity);
    if (idx !== bestIdx) return idx > bestIdx ? p : best;
    return p.price > best.price ? p : best;
  });
}

/** Roll luckRolls(luck) times, keep the rarest result.
 *  Необычные и редкие номера выпадают в ~1.5 раза чаще: обычный номер
 *  получает второй шанс — второй бросок может заменить его на необычный
 *  или редкий (эпики и выше от этого не учащаются) */
export function rollBestPlate(luck: number, rng: RollSource): GeneratedPlate {
  const rolls = luckRolls(luck);
  let best: GeneratedPlate | null = null;
  for (let i = 0; i < rolls; i++) {
    let plate = generatePlate(luck, randomRolls(rng));
    if (plate.rarity === 'common') {
      const second = generatePlate(luck, randomRolls(rng));
      if (second.rarity === 'uncommon' || second.rarity === 'rare') plate = second;
    }
    if (best === null) {
      best = plate;
      continue;
    }
    best = bestOfPlates([best, plate]);
  }
  return best!;
}

/** Buff as stored in DB / sent to the client */
export interface ActiveBuff {
  itemId: ShopItemId;
  category: BuffCategory;
  value: number;
  /** null for guarantee buffs — they burn on the next spin */
  expiresAt: number | null;
  /** When the buff was activated — money ×2 applies only to income accrued after it */
  startedAt?: number;
}

/** Owned-but-not-activated item stack */
export interface OwnedItem {
  itemId: ShopItemId;
  qty: number;
}

/** Timed buffs that are still running (guarantees never expire by time) */
export function activeBuffs(buffs: ActiveBuff[], now: number): ActiveBuff[] {
  return buffs.filter((b) => b.expiresAt === null || b.expiresAt > now);
}

/** Base stats with timed buffs applied (speed → 1 s cooldown, luck → multiplied).
 *  Luck always includes LUCK_BASE so potions work even without luck upgrades */
export function effectiveStats(stats: PlayerStats, buffs: ActiveBuff[], now: number): PlayerStats {
  const active = activeBuffs(buffs, now);
  let cooldownMs = stats.cooldownMs;
  let luck = stats.luck + LUCK_BASE;
  for (const b of active) {
    if (b.category === 'speed') cooldownMs = FAST_SPIN_COOLDOWN_MS;
    else if (b.category === 'luck') luck *= b.value;
  }
  return { ...stats, cooldownMs, luck: Number(luck.toFixed(2)) };
}

/** Sell price & slot income multiplier while a money buff is active */
export function moneyMultiplier(buffs: ActiveBuff[], now: number): number {
  return activeBuffs(buffs, now).some((b) => b.category === 'money') ? 2 : 1;
}

export function canActivate(
  items: OwnedItem[],
  buffs: ActiveBuff[],
  itemId: ShopItemId,
  now: number,
): { ok: true } | { ok: false; error: string } {
  const item = SHOP_ITEMS[itemId];
  if (!item) return { ok: false, error: 'Предмет не найден' };
  const owned = items.find((i) => i.itemId === itemId);
  if (!owned || owned.qty < 1) return { ok: false, error: 'Предмета нет в инвентаре' };
  if (activeBuffs(buffs, now).some((b) => b.category === item.category)) {
    return { ok: false, error: 'Бафф этой категории уже активен' };
  }
  return { ok: true };
}

/** 'epic' / 'mythic' / 'legendary' for guarantee items, null for everything else */
export function guaranteeRarityOf(itemId: ShopItemId): Extract<Rarity, 'epic' | 'mythic' | 'legendary'> | null {
  if (itemId === 'guarantee_epic') return 'epic';
  if (itemId === 'guarantee_mythic') return 'mythic';
  if (itemId === 'guarantee_legendary') return 'legendary';
  return null;
}

const MAX_GUARANTEE_TRIES = 200_000;

/** Fallback construction used only if rejection sampling misses (practically
 *  never). Each builder pins the pattern of its rarity under the CURRENT
 *  combo ladder */
function buildGuaranteedPlate(kind: 'epic' | 'mythic' | 'legendary', rng: RollSource): GeneratedPlate {
  const LETTERS = 'ABEKMHOPCTYX';
  const SERIES = Object.keys(BLAT_SERIES);
  const pick = () => LETTERS[Math.floor(rng.next() * LETTERS.length) % LETTERS.length]!;
  const digit = Math.floor(rng.next() * 10);
  const rolls = (l1: number, d1: number, d2: number, d3: number, l2: number, l3: number): GeneratedPlate =>
    generatePlate(0, {
      rarityRoll: 0,
      letter1: l1 / 12 + 0.001,
      digit1: d1 / 10 + 0.01,
      digit2: d2 / 10 + 0.01,
      digit3: d3 / 10 + 0.01,
      letter2: l2 / 12 + 0.001,
      letter3: l3 / 12 + 0.001,
      region: rng.next(),
      quality: rng.next(),
    });
  const li = (ch: string) => LETTERS.indexOf(ch);
  if (kind === 'legendary') {
    // три одинаковые цифры + блатная серия → legendary
    const series = SERIES[Math.floor(rng.next() * SERIES.length) % SERIES.length]!;
    return rolls(li(series[0]!), digit, digit, digit, li(series[1]!), li(series[2]!));
  }
  const l = pick();
  if (kind === 'epic') {
    // все буквы одинаковые, цифры различные (без пар и троек) → epic
    const d2 = (digit + 1) % 10;
    const d3 = (digit + 2) % 10;
    return rolls(li(l), digit, d2, d3, li(l), li(l));
  }
  // все буквы одинаковые + пара цифр → mythic
  return rolls(li(l), digit, digit, (digit + 1) % 10, li(l), li(l));
}

/** Roll until the combination pattern matches the guaranteed rarity */
export function generateGuaranteedPlate(
  kind: 'epic' | 'mythic' | 'legendary',
  luck: number,
  rng: RollSource,
): GeneratedPlate {
  for (let i = 0; i < MAX_GUARANTEE_TRIES; i++) {
    const plate = generatePlate(luck, randomRolls(rng));
    if (plate.rarity === kind) return plate;
  }
  return buildGuaranteedPlate(kind, rng);
}
