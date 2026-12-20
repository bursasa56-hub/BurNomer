import {
  applyMarketFilters,
  computeStats,
  inventoryFree,
  marketPayout,
  passLevelFromXp,
  plateIncomePerHour,
  type MarketFilters,
  type MarketListing,
  type PublicPlayerProfile,
  type PublicPlate,
} from '@burnomer/shared';
import { db, type ListingRow, type PlateRow, type UserRow } from './db/index.js';
import { countInventory, freezePlateIncome, getSpinsCount, getUpgrades } from './game.js';
import { getActiveSeason } from './season.js';
import { trackQuest } from './quests.js';

const MAX_LISTING_PRICE = 1_000_000_000;
const NO_SPACE_ERROR = 'В инвентаре нет места — продайте номер или прокачайте вместимость';

function hasFreePlace(userId: number): boolean {
  return inventoryFree(computeStats(getUpgrades(userId)), countInventory(userId)) >= 1;
}

interface ListingJoinRow {
  listing_id: number;
  listing_price: number;
  listing_created: number;
  plate_id: number;
  chars: string;
  region: string;
  rarity: string;
  quality: number;
  plate_price: number;
  plate_created: number;
  seller_id: number;
  seller_name: string | null;
}

const LISTING_SELECT = `
  SELECT l.id AS listing_id, l.price AS listing_price, l.created_at AS listing_created,
         p.id AS plate_id, p.chars, p.region, p.rarity, p.quality, p.price AS plate_price,
         p.created_at AS plate_created, p.equipped,
         u.id AS seller_id, u.username AS seller_name
  FROM market_listings l
  JOIN plates p ON p.id = l.plate_id
  JOIN users u ON u.id = l.seller_id`;

function rowToPlate(r: ListingJoinRow): PublicPlate {
  return {
    id: r.plate_id,
    chars: r.chars,
    region: r.region,
    rarity: r.rarity,
    quality: r.quality,
    price: r.plate_price,
    equipped: false,
    incomePerHour: plateIncomePerHour(r.plate_price),
    createdAt: r.plate_created,
  };
}

function rowToListing(r: ListingJoinRow): MarketListing {
  return {
    id: r.listing_id,
    price: r.listing_price,
    createdAt: r.listing_created,
    plate: rowToPlate(r),
    seller: { id: r.seller_id, username: r.seller_name, level: 0 },
  };
}

/** Active market listings, filtered and sorted per the request */
export function getMarket(filters: MarketFilters, limit = 200): MarketListing[] {
  const rows = db
    .prepare(`${LISTING_SELECT} WHERE l.status = 'active' ORDER BY l.created_at DESC, l.id DESC LIMIT ?`)
    .all(limit) as ListingJoinRow[];
  const xpStmt = db.prepare('SELECT pass_xp FROM users WHERE id = ?');
  const levels = new Map<number, number>();
  for (const sellerId of new Set(rows.map((r) => r.seller_id))) {
    const { pass_xp } = xpStmt.get(sellerId) as { pass_xp: number };
    levels.set(sellerId, passLevelFromXp(pass_xp));
  }
  const listings = rows.map((r) => ({
    ...rowToListing(r),
    seller: { id: r.seller_id, username: r.seller_name, level: levels.get(r.seller_id) ?? 1 },
  }));
  return applyMarketFilters(listings, filters);
}

export function listPlate(
  user: UserRow,
  plateId: number,
  price: number,
): { ok: true } | { ok: false; error: string } {
  if (!Number.isInteger(price) || price < 1 || price > MAX_LISTING_PRICE) {
    return { ok: false, error: 'Некорректная цена' };
  }
  const plate = db
    .prepare('SELECT * FROM plates WHERE id = ? AND user_id = ?')
    .get(plateId, user.id) as PlateRow | undefined;
  if (!plate) return { ok: false, error: 'Номер не найден' };
  const listed = db
    .prepare("SELECT 1 FROM market_listings WHERE plate_id = ? AND status = 'active'")
    .get(plateId);
  if (listed) return { ok: false, error: 'Номер уже выставлен на рынок' };
  const tx = db.transaction(() => {
    // Listed plates leave the slots — their earned income goes to the frozen pot
    if (plate.equipped === 1) freezePlateIncome(user, plate);
    if (plate.equipped === 1) {
      db.prepare('UPDATE plates SET equipped = 0, equipped_at = NULL WHERE id = ?').run(plate.id);
    }
    db.prepare(
      "INSERT INTO market_listings (plate_id, seller_id, price, status, created_at) VALUES (?, ?, ?, 'active', ?)",
    ).run(plate.id, user.id, price, Date.now());
  });
  tx();
  return { ok: true };
}

export function cancelListing(user: UserRow, listingId: number): { ok: true } | { ok: false; error: string } {
  const listing = db
    .prepare("SELECT * FROM market_listings WHERE id = ? AND status = 'active'")
    .get(listingId) as ListingRow | undefined;
  if (!listing) return { ok: false, error: 'Лот не найден' };
  if (listing.seller_id !== user.id) return { ok: false, error: 'Это не ваш лот' };
  // the plate comes back into the seller's inventory
  if (!hasFreePlace(user.id)) return { ok: false, error: `${NO_SPACE_ERROR} (лот вернётся в инвентарь)` };
  db.prepare("UPDATE market_listings SET status = 'cancelled' WHERE id = ? AND status = 'active'").run(listing.id);
  return { ok: true };
}

export function buyListing(
  user: UserRow,
  listingId: number,
): { ok: true; balance: number } | { ok: false; error: string } {
  const listing = db
    .prepare('SELECT * FROM market_listings WHERE id = ?')
    .get(listingId) as ListingRow | undefined;
  if (!listing || listing.status !== 'active') return { ok: false, error: 'Лот недоступен — его уже купили или сняли' };
  if (listing.seller_id === user.id) return { ok: false, error: 'Нельзя купить свой лот' };
  if (user.balance < listing.price) return { ok: false, error: 'Недостаточно средств' };
  // the bought plate lands in the buyer's inventory
  if (!hasFreePlace(user.id)) return { ok: false, error: NO_SPACE_ERROR };

  const payout = marketPayout(listing.price);
  const tx = db.transaction((): { ok: true } | { ok: false; error: string } => {
    const stillActive = db
      .prepare("SELECT 1 FROM market_listings WHERE id = ? AND status = 'active'")
      .get(listing.id);
    if (!stillActive) return { ok: false, error: 'Лот недоступен — его уже купили или сняли' };
    if (!hasFreePlace(user.id)) return { ok: false, error: NO_SPACE_ERROR };
    db.prepare('UPDATE users SET balance = balance - ? WHERE id = ?').run(listing.price, user.id);
    db.prepare('UPDATE users SET balance = balance + ?, total_sold = total_sold + ? WHERE id = ?').run(
      payout,
      payout,
      listing.seller_id,
    );
    db.prepare('UPDATE plates SET user_id = ?, equipped = 0, equipped_at = NULL WHERE id = ?').run(
      user.id,
      listing.plate_id,
    );
    db.prepare(
      "UPDATE market_listings SET status = 'sold', buyer_id = ?, sold_at = ? WHERE id = ?",
    ).run(user.id, Date.now(), listing.id);
    return { ok: true };
  });
  const res = tx();
  if (!res.ok) return res;
  user.balance -= listing.price;
  // buyer-side quest progress
  trackQuest(user.id, 'buy_market', 1);
  // seller-side quest progress: a MARKET sale (player-to-player)
  trackQuest(listing.seller_id, 'sell_on_market', 1);
  trackQuest(listing.seller_id, 'sell_10', 1);
  trackQuest(listing.seller_id, 'sales_100k', payout);
  return { ok: true, balance: user.balance };
}

export function getPlayerProfile(userId: number): PublicPlayerProfile | null {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  if (!user) return null;
  const plates = db
    .prepare('SELECT * FROM plates WHERE user_id = ? ORDER BY price DESC, created_at DESC')
    .all(userId) as PlateRow[];
  // Season spin stats are still shown on the profile; the level now comes from pass XP
  const season = getActiveSeason();
  const seasonSpins = season
    ? (db.prepare('SELECT COUNT(*) AS c FROM season_spins WHERE season_id = ? AND user_id = ?').get(season.id, userId) as { c: number }).c
    : 0;
  const level = passLevelFromXp(user.pass_xp);
  const seasonUser = season
    ? (db.prepare('SELECT balance FROM season_users WHERE season_id = ? AND user_id = ?').get(season.id, userId) as
        | { balance: number }
        | undefined)
    : undefined;
  const seasonPlates = season
    ? (db.prepare('SELECT * FROM season_plates WHERE season_id = ? AND user_id = ? ORDER BY price DESC').all(season.id, userId) as PlateRow[])
    : [];
  const seasonCollection = seasonPlates.reduce((s, p) => s + p.price, 0);
  return {
    id: user.id,
    username: user.username,
    level,
    spins: getSpinsCount(userId),
    totalSold: user.total_sold,
    collectionValue: plates.reduce((s, p) => s + p.price, 0),
    plates: plates.map((p) => ({
      id: p.id,
      chars: p.chars,
      region: p.region,
      rarity: p.rarity,
      quality: p.quality,
      price: p.price,
      equipped: p.equipped === 1,
      incomePerHour: plateIncomePerHour(p.price),
      createdAt: p.created_at,
    })),
    season: season && seasonUser
      ? {
          spins: seasonSpins,
          balance: seasonUser.balance,
          collectionValue: seasonCollection,
          plates: seasonPlates.map((p) => ({
            id: p.id,
            chars: p.chars,
            region: p.region,
            rarity: p.rarity,
            quality: p.quality,
            price: p.price,
            equipped: p.equipped === 1,
            incomePerHour: plateIncomePerHour(p.price),
            createdAt: p.created_at,
          })),
        }
      : null,
  };
}
