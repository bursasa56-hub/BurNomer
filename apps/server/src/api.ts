import type { FastifyInstance } from 'fastify';
import type { SeasonRow, UserRow } from './db/index.js';
import { db } from './db/index.js';
import {
  SHOP_ITEMS,
  RARITY_ORDER,
  WHEEL_PRICE_STARS,
  WHEEL_SEASON_PRICE_STARS,
  rollWheelItem,
  computeStats,
  effectiveStats,
  seasonPriceStars,
  discountedPrice,
  type MarketFilters,
  type MarketSort,
  type PassTrack,
  type Rarity,
  type ShopItemId,
} from '@burnomer/shared';
import {
  getOrCreateUser,
  signSession,
  validateInitData,
  verifySession,
} from './auth.js';
import {
  activateItem,
  activateWheelSpin,
  buyUpgrade,
  claimDaily,
  collect,
  findPlayerByUsername,
  getActiveBuffs,
  getHistory,
  getLeaderboard,
  getOwnedItems,
  getState,
  getUpgrades,
  grantItem,
  resetAllPlayersProgress,
  resetPlayerProgress,
  sellBulk,
  sellPlate,
  setEquip,
  spin,
} from './game.js';
import {
  adminSeasonState,
  clearSeasonHistory,
  deleteSeasonHistory,
  dismissFlag,
  findSeasonPlayer,
  finishSeason,
  getActiveSeason,
  getLatestSeason,
  getSeasonState,
  getSeasonUser,
  listSuspicious,
  resetSeasonUser,
  seasonHistory,
  seasonLeaderboard,
  seasonPublicInfo,
  seasonStore,
  setSeasonPrizes,
  startSeason,
} from './season.js';
import { checkSpinPattern } from './seasonAnticheat.js';
import { buyListing, cancelListing, getPlayerProfile, getMarket, listPlate } from './market.js';
import { getBot, broadcastMedia, broadcastText } from './notify.js';
import { adminStats, createPromo, createTemplate, deletePromo, deleteTemplate, listPromos, listTemplates, redeemPromo } from './promo.js';
import { touchLastSeen } from './presence.js';
import { getSchedule, setSchedule } from './scheduler.js';
import { checkSocialTask, getTaskStates } from './tasks.js';
import {
  countUnreadSupport,
  decodePhotoUpload,
  getSupportPhoto,
  getSupportThread,
  listSupportThreads,
  markSupportRead,
  replySupport,
  sendSupportMessage,
} from './support.js';
import { consumeBroadcastMedia, decodeBroadcastMedia, saveBroadcastMedia } from './broadcast.js';
import { createWheelSpin } from './wheel.js';
import { dismissCaptchaFlag, forceCaptcha, issueCaptcha, listCaptchaFlags, solveCaptcha } from './captcha.js';
import { adminPassState, claimPassReward, deleteDraft, duplicatePass, finishActivePass, getActivePass, getPassState, grantPremium, launchPass, notifyPassStart, savePassDraft, setPassReward } from './pass.js';
import { activeDiscounts, deleteDiscount, discountPercentFor, listAdminDiscounts, upsertDiscount } from './discounts.js';
import { claimQuest, ensureDailyLogin, recordPlayMinute } from './quests.js';
import { config } from './config.js';
import type { AdminPromoCreateInput } from '@burnomer/shared';

export interface AuthedRequest extends FastifyInstance {
  user?: UserRow;
}

/** tg_id → resolved avatar file path (Telegram profile photos rarely change) */
const avatarFileCache = new Map<number, { path: string; at: number }>();
const AVATAR_CACHE_TTL = 6 * 3_600_000;

function getUserFromRequest(request: { headers: Record<string, string | string[] | undefined> }): UserRow | null {
  const auth = request.headers.authorization;
  if (typeof auth !== 'string' || !auth.startsWith('Bearer ')) return null;
  const userId = verifySession(auth.slice(7));
  if (userId === null) return null;
  return (db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined) ?? null;
}

export function registerApi(app: FastifyInstance): void {
  app.post('/api/auth', async (request, reply) => {
    const body = request.body as { initData?: string } | null;
    const initData = body?.initData ?? '';

    let tgUser = validateInitData(initData);
    if (!tgUser && config.devMode && initData === 'dev') {
      tgUser = { id: 1, username: 'dev_player' };
    }
    if (!tgUser) {
      return reply.code(401).send({ error: 'Невалидная авторизация' });
    }
    const user = getOrCreateUser(tgUser.id, tgUser.username ?? null, tgUser.photo_url ?? null);
    return { token: signSession(user.id), userId: user.id };
  });

  app.addHook('preHandler', async (request, reply) => {
    if (
      !request.url.startsWith('/api/') ||
      request.url === '/api/auth' ||
      request.url === '/api/leaderboard' ||
      request.url === '/api/season/public' ||
      request.url === '/api/season/leaderboard' ||
      request.url.startsWith('/api/avatar/')
    ) {
      return;
    }
    const user = getUserFromRequest(request);
    if (!user) {
      await reply.code(401).send({ error: 'Требуется авторизация' });
    } else {
      (request as unknown as { user: UserRow }).user = user;
      touchLastSeen(user.id);
    }
  });

  app.get('/api/state', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    ensureDailyLogin(user);
    return getState(user);
  });

  app.post('/api/spin', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const body = request.body as { count?: number } | null;
    const result = spin(user, Math.round(body?.count ?? 1));
    if (!result.ok) {
      return reply.code(400).send({
        error: result.error,
        ...(result.captchaRequired ? { captchaRequired: true } : {}),
      });
    }
    return result.result;
  });

  app.post('/api/plates/:id/sell', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const id = Number((request.params as { id: string }).id);
    const result = sellPlate(user, id);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.post('/api/plates/:id/equip', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const id = Number((request.params as { id: string }).id);
    const result = setEquip(user, id, true);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.post('/api/plates/:id/unequip', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const id = Number((request.params as { id: string }).id);
    const result = setEquip(user, id, false);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.post('/api/collect', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    return collect(user);
  });

  app.post('/api/presence/playtime', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    recordPlayMinute(user.id);
    return { ok: true };
  });

  app.post('/api/quests/claim', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const body = request.body as { id?: string } | null;
    const result = claimQuest(user.id, body?.id ?? '');
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.post('/api/daily', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const result = claimDaily(user);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.get('/api/pass', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    return getPassState(user);
  });

  // Badge seen: marked only when the pass SCREEN opens (spec §8) — not on
  // background price fetches like the shop's premium card
  app.post('/api/pass/seen', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    const pass = getActivePass();
    if (pass && user.pass_seen_pass_id !== pass.id) {
      db.prepare('UPDATE users SET pass_seen_pass_id = ? WHERE id = ?').run(pass.id, user.id);
    }
    return { ok: true };
  });

  app.post('/api/pass/claim', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const body = request.body as { level?: number; track?: string } | null;
    const level = Math.round(Number(body?.level));
    const track: PassTrack = body?.track === 'premium' ? 'premium' : 'free';
    const result = claimPassReward(user, level, track);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.post('/api/pass/premium-invoice', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const pass = getActivePass();
    if (!pass) return reply.code(400).send({ error: 'Пасс не активен' });
    if (user.pass_premium_pass_id === pass.id) return reply.code(400).send({ error: 'Платный пропуск уже куплен' });
    const bot = getBot();
    if (!bot) return reply.code(503).send({ error: 'Платежи недоступны' });
    const price = discountedPrice(pass.premium_price_stars, discountPercentFor('pass'));
    const url = await bot.api.createInvoiceLink(
      'Платный пропуск',
      `Пропуск «${pass.name}»: премиум-награды на всех уровнях`,
      `pass:${pass.id}:${user.tg_id}`,
      '',
      'XTR',
      [{ label: 'Платный пропуск', amount: price }],
    );
    return { url, price };
  });

  app.post('/api/pass/premium-dev', async (request, reply) => {
    if (!config.devMode) return reply.code(403).send({ error: 'Доступно только в dev-режиме' });
    const user = (request as unknown as { user: UserRow }).user;
    const pass = getActivePass();
    if (!pass) return reply.code(400).send({ error: 'Пасс не активен' });
    grantPremium(user.id, pass.id);
    return { ok: true };
  });

  // Подарок: платный пропуск другому игроку
  app.post('/api/pass/gift-invoice', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const pass = getActivePass();
    if (!pass) return reply.code(400).send({ error: 'Пасс не активен' });
    const body = request.body as { recipientId?: number } | null;
    const rec = Number.isInteger(Number(body?.recipientId))
      ? (db.prepare('SELECT id, username, pass_premium_pass_id FROM users WHERE id = ?').get(Number(body!.recipientId)) as
          | { id: number; username: string | null; pass_premium_pass_id: number | null }
          | undefined)
      : undefined;
    if (!rec) return reply.code(400).send({ error: 'Получатель не найден' });
    if (rec.id === user.id) return reply.code(400).send({ error: 'Себе подарок не нужен — купи обычной кнопкой 🙂' });
    if (rec.pass_premium_pass_id === pass.id) return reply.code(400).send({ error: 'У получателя уже есть пропуск на этот пасс' });
    const bot = getBot();
    if (!bot) return reply.code(503).send({ error: 'Платежи недоступны' });
    const price = discountedPrice(pass.premium_price_stars, discountPercentFor('pass'));
    const url = await bot.api.createInvoiceLink(
      'Подарок: Платный пропуск'.slice(0, 32),
      `Подарок игроку @${rec.username ?? rec.id}: пропуск «${pass.name}»`.slice(0, 255),
      `passgift:${pass.id}:${rec.id}:${user.tg_id}`,
      '',
      'XTR',
      [{ label: 'Подарок: Платный пропуск'.slice(0, 32), amount: price }],
    );
    return { url, price };
  });

  app.post('/api/pass/gift-dev', async (request, reply) => {
    if (!config.devMode) return reply.code(403).send({ error: 'Доступно только в dev-режиме' });
    const user = (request as unknown as { user: UserRow }).user;
    const pass = getActivePass();
    if (!pass) return reply.code(400).send({ error: 'Пасс не активен' });
    const body = request.body as { recipientId?: number } | null;
    const rec = Number.isInteger(Number(body?.recipientId))
      ? (db.prepare('SELECT id FROM users WHERE id = ?').get(Number(body!.recipientId)) as { id: number } | undefined)
      : undefined;
    if (!rec) return reply.code(400).send({ error: 'Получатель не найден' });
    if (rec.id === user.id) return reply.code(400).send({ error: 'Себе — обычной кнопкой' });
    grantPremium(rec.id, pass.id);
    return { ok: true };
  });

  app.post('/api/upgrades/:nodeId', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const nodeId = (request.params as { nodeId: string }).nodeId;
    const result = buyUpgrade(user, nodeId);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.get('/api/leaderboard', async () => {
    return { entries: getLeaderboard() };
  });

  app.get('/api/history', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    return { items: getHistory(user) };
  });

  app.get('/api/market', async (request) => {
    const q = request.query as {
      rarity?: string;
      priceMin?: string;
      priceMax?: string;
      sort?: string;
      limit?: string;
    };
    const filters: MarketFilters = {
      rarities: q.rarity
        ? q.rarity.split(',').filter((r): r is Rarity => RARITY_ORDER.includes(r as Rarity))
        : undefined,
      priceMin: q.priceMin !== undefined && q.priceMin !== '' ? Number(q.priceMin) : null,
      priceMax: q.priceMax !== undefined && q.priceMax !== '' ? Number(q.priceMax) : null,
      sort: (['price_asc', 'price_desc', 'newest', 'rarity'].includes(q.sort ?? '')
        ? q.sort
        : 'newest') as MarketSort,
    };
    const limitRaw = Number(q.limit);
    const limit = Number.isFinite(limitRaw) && limitRaw >= 1 ? Math.min(Math.round(limitRaw), 200) : 200;
    return { items: getMarket(filters, limit) };
  });

  app.post('/api/market/list', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const body = request.body as { plateId?: number; price?: number } | null;
    const plateId = Math.round(Number(body?.plateId));
    const price = Math.round(Number(body?.price));
    const result = listPlate(user, plateId, price);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.post('/api/market/:id/cancel', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const id = Number((request.params as { id: string }).id);
    const result = cancelListing(user, id);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.post('/api/market/:id/buy', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const id = Number((request.params as { id: string }).id);
    const result = buyListing(user, id);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.get('/api/players/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const profile = Number.isFinite(id) ? getPlayerProfile(Math.round(id)) : null;
    if (!profile) return reply.code(404).send({ error: 'Игрок не найден' });
    return profile;
  });

  app.post('/api/plates/sell-bulk', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const body = request.body as { ids?: number[] } | null;
    const ids = Array.isArray(body?.ids) ? body!.ids!.map(Number).filter(Number.isFinite) : [];
    const result = sellBulk(user, ids);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.post('/api/shop/invoice', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const body = request.body as { itemId?: string } | null;
    const itemId = body?.itemId as ShopItemId | undefined;
    const item = itemId ? SHOP_ITEMS[itemId] : undefined;
    if (!item) return reply.code(400).send({ error: 'Предмет не найден' });
    const bot = getBot();
    if (!bot) return reply.code(503).send({ error: 'Платежи недоступны' });
    const price = discountedPrice(item.priceStars, discountPercentFor(`item:${item.id}`));
    // Stars invoices: empty provider_token, currency XTR
    const url = await bot.api.createInvoiceLink(
      item.name.slice(0, 32),
      item.description.slice(0, 255),
      `item:${item.id}:${user.tg_id}`,
      '',
      'XTR',
      [{ label: item.name.slice(0, 32), amount: price }],
    );
    return { url, price };
  });

  // ---------- Колесо фортуны ----------

  /** Бесплатные прокрутки из промокодов тратятся первыми: приз выдаётся
   *  сразу (без счёта), price = 0 сигнализирует клиенту об отсутствии счёта */
  function takeFreeWheelSpin(user: UserRow): ShopItemId | null {
    if ((user.wheel_spins ?? 0) <= 0) return null;
    const used = db.prepare('UPDATE users SET wheel_spins = wheel_spins - 1 WHERE id = ? AND wheel_spins > 0').run(user.id);
    if (used.changes === 0) return null;
    user.wheel_spins -= 1;
    return rollWheelItem();
  }

  app.post('/api/shop/wheel', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    if (config.devMode) {
      // dev-режим: прокрутка без оплаты, приз сразу в инвентарь
      const itemId = rollWheelItem();
      grantItem(user.id, itemId);
      return { url: null, itemId, price: WHEEL_PRICE_STARS };
    }
    const freeItemId = takeFreeWheelSpin(user);
    if (freeItemId) {
      grantItem(user.id, freeItemId);
      return { url: null, itemId: freeItemId, price: 0 };
    }
    try {
      return await createWheelSpin(user, false);
    } catch (e) {
      return reply.code(503).send({ error: e instanceof Error ? e.message : 'Платежи недоступны' });
    }
  });

  app.post('/api/season/shop/wheel', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const season = await requireSeason();
    if (!season) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    getSeasonUser(user, season);
    if (config.devMode) {
      const itemId = rollWheelItem();
      grantItem(user.id, itemId, 1, seasonStore(season.id));
      return { url: null, itemId, price: WHEEL_SEASON_PRICE_STARS };
    }
    const freeItemId = takeFreeWheelSpin(user);
    if (freeItemId) {
      grantItem(user.id, freeItemId, 1, seasonStore(season.id));
      return { url: null, itemId: freeItemId, price: 0 };
    }
    try {
      return await createWheelSpin(user, true);
    } catch (e) {
      return reply.code(503).send({ error: e instanceof Error ? e.message : 'Платежи недоступны' });
    }
  });

  app.post('/api/shop/dev-buy', async (request, reply) => {
    if (!config.devMode) return reply.code(403).send({ error: 'Доступно только в dev-режиме' });
    const user = (request as unknown as { user: UserRow }).user;
    const body = request.body as { itemId?: string } | null;
    const itemId = body?.itemId as ShopItemId | undefined;
    if (!itemId || !SHOP_ITEMS[itemId]) return reply.code(400).send({ error: 'Предмет не найден' });
    grantItem(user.id, itemId);
    return { items: getOwnedItems(user.id) };
  });

  // ---------- Подарки (item → другому игроку, оплата Stars) ----------

  app.post('/api/gift/lookup', async (request, reply) => {
    const body = request.body as { username?: string } | null;
    const username = (body?.username ?? '').trim();
    if (username.length < 3) return reply.code(400).send({ error: 'Введите юзернейм' });
    const rec = db
      .prepare('SELECT id, username FROM users WHERE LOWER(username) = LOWER(?)')
      .get(username) as { id: number; username: string } | undefined;
    if (!rec) return reply.code(404).send({ error: 'Игрок с таким юзернеймом не найден' });
    return { id: rec.id, username: rec.username };
  });

  app.post('/api/gift/invoice', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const body = request.body as { itemId?: string; recipientId?: number } | null;
    const item = body?.itemId ? SHOP_ITEMS[body.itemId as ShopItemId] : undefined;
    if (!item) return reply.code(400).send({ error: 'Предмет не найден' });
    const rec = Number.isInteger(Number(body?.recipientId))
      ? (db.prepare('SELECT id, username FROM users WHERE id = ?').get(Number(body!.recipientId)) as
          | { id: number; username: string | null }
          | undefined)
      : undefined;
    if (!rec) return reply.code(400).send({ error: 'Получатель не найден' });
    if (rec.id === user.id) return reply.code(400).send({ error: 'Себе подарок не нужен — купи обычной кнопкой 🙂' });
    const bot = getBot();
    if (!bot) return reply.code(503).send({ error: 'Платежи недоступны' });
    const price = discountedPrice(item.priceStars, discountPercentFor(`item:${item.id}`));
    const url = await bot.api.createInvoiceLink(
      `Подарок: ${item.name}`.slice(0, 32),
      `Подарок игроку @${rec.username ?? rec.id}: ${item.description}`.slice(0, 255),
      `gift:${item.id}:${rec.id}:${user.tg_id}`,
      '',
      'XTR',
      [{ label: `Подарок: ${item.name}`.slice(0, 32), amount: price }],
    );
    return { url, price };
  });

  app.post('/api/gift/dev', async (request, reply) => {
    if (!config.devMode) return reply.code(403).send({ error: 'Доступно только в dev-режиме' });
    const user = (request as unknown as { user: UserRow }).user;
    const body = request.body as { itemId?: string; recipientId?: number } | null;
    const item = body?.itemId ? SHOP_ITEMS[body.itemId as ShopItemId] : undefined;
    const rec = Number.isInteger(Number(body?.recipientId))
      ? (db.prepare('SELECT id FROM users WHERE id = ?').get(Number(body!.recipientId)) as { id: number } | undefined)
      : undefined;
    if (!item || !rec) return reply.code(400).send({ error: 'Не найдено' });
    if (rec.id === user.id) return reply.code(400).send({ error: 'Себе — обычной кнопкой' });
    grantItem(rec.id, item.id);
    return { ok: true };
  });

  app.post('/api/items/:itemId/activate', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const itemId = (request.params as { itemId: string }).itemId as ShopItemId;
    // «Прокрутка колеса» — не бафф: активация пополняет счётчик прокруток
    if (itemId === 'wheel_spin') {
      const wheel = activateWheelSpin(user);
      if (!wheel.ok) return reply.code(400).send({ error: wheel.error });
      return { buffs: getActiveBuffs(user.id), items: wheel.items };
    }
    const result = activateItem(user, itemId);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  // ---------- Promo codes ----------

  app.post('/api/promo/redeem', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const body = request.body as { code?: string } | null;
    const result = redeemPromo(user, body?.code ?? '');
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  // ---------- Season mode ----------

  app.get('/api/season/public', async () => seasonPublicInfo());

  app.get('/api/season/leaderboard', async () => {
    const season = getActiveSeason() ?? getLatestSeason();
    return { entries: season ? seasonLeaderboard(season.id) : [] };
  });

  /** Guard: every game action requires an active season */
  async function requireSeason(): Promise<SeasonRow | null> {
    return getActiveSeason();
  }

  app.get('/api/season/state', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    const result = await getSeasonState(user);
    return result.state;
  });

  app.post('/api/season/spin', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const season = await requireSeason();
    if (!season) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    const su = getSeasonUser(user, season);
    if (!su) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    const body = request.body as { count?: number } | null;
    const store = seasonStore(season.id);
    const result = spin(su, Math.round(body?.count ?? 1), store);
    if (!result.ok) {
      return reply.code(400).send({
        error: result.error,
        ...(result.captchaRequired ? { captchaRequired: true } : {}),
      });
    }
    // fire-and-forget anti-clicker check with the player's actual cooldown
    const stats = effectiveStats(computeStats(getUpgrades(su.id, store)), getActiveBuffs(su.id, store), Date.now());
    try {
      checkSpinPattern(season, user, stats.cooldownMs);
    } catch {
      /* detector must never break a committed spin */
    }
    return result.result;
  });

  app.post('/api/season/plates/:id/sell', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const season = await requireSeason();
    if (!season) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    const su = getSeasonUser(user, season);
    if (!su) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    const id = Number((request.params as { id: string }).id);
    const result = sellPlate(su, id, seasonStore(season.id));
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.get('/api/avatar/:userId', async (request, reply) => {
    const userId = Number((request.params as { userId: string }).userId);
    if (!Number.isFinite(userId)) return reply.code(400).send({ error: 'Неверный id' });
    const bot = getBot();
    if (!bot || !config.botToken) return reply.code(503).send({ error: 'Бот недоступен' });
    try {
      let cached = avatarFileCache.get(userId);
      if (!cached || Date.now() - cached.at > AVATAR_CACHE_TTL) {
        let file_path: string | null = null;
        // 1) photo_url stored at auth time — covers players the bot has never
        //    messaged (getUserProfilePhotos fails for them)
        const row = db.prepare('SELECT tg_id, photo_url FROM users WHERE id = ?').get(userId) as
          | { tg_id: number; photo_url: string | null }
          | undefined;
        if (!row) return reply.code(404).send({ error: 'Игрок не найден' });
        if (row.photo_url) file_path = row.photo_url;
        // 2) bot API fallback for players known to the bot
        if (!file_path) {
          const photos = await bot.api.getUserProfilePhotos(row.tg_id, { limit: 1 });
          const sizes = photos.photos[0];
          if (!sizes || sizes.length === 0) return reply.code(404).send({ error: 'Нет фото' });
          // smallest size that is still crisp for a 40px avatar
          const size = sizes.find((s) => s.width >= 160) ?? sizes[sizes.length - 1]!;
          const file = await bot.api.getFile(size.file_id);
          if (!file.file_path) return reply.code(404).send({ error: 'Нет фото' });
          file_path = file.file_path;
        }
        cached = { path: file_path, at: Date.now() };
        avatarFileCache.set(userId, cached);
      }
      // proxy the bytes — the upstream URL contains the bot token
      const upstream = await fetch(
        cached.path.startsWith('http')
          ? cached.path
          : `https://api.telegram.org/file/bot${config.botToken}/${cached.path}`,
      );
      if (!upstream.ok) return reply.code(404).send({ error: 'Нет фото' });
      const buf = Buffer.from(await upstream.arrayBuffer());
      return reply
        .header('Content-Type', upstream.headers.get('content-type') ?? 'image/jpeg')
        .header('Cache-Control', 'public, max-age=86400')
        .send(buf);
    } catch {
      return reply.code(404).send({ error: 'Нет фото' });
    }
  });

  app.post('/api/tutorial/step', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    const body = request.body as { step?: number } | null;
    const step = Math.max(0, Math.min(18, Math.round(body?.step ?? 0)));
    // monotonic: the tutorial never goes backwards
    db.prepare('UPDATE users SET tutorial_step = MAX(tutorial_step, ?) WHERE id = ?').run(step, user.id);
    return { ok: true, step };
  });

  app.post('/api/tutorial/replay', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    // explicit replay from the profile menu: reset the step so the
    // monotonic step updates work from the beginning again
    db.prepare('UPDATE users SET tutorial_step = 0, tutorial_done = 0 WHERE id = ?').run(user.id);
    return { ok: true };
  });

  app.post('/api/tutorial/done', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    db.prepare('UPDATE users SET tutorial_done = 1, tutorial_step = 18 WHERE id = ?').run(user.id);
    return { ok: true };
  });

  app.post('/api/season/intro-seen', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    const seasonId = Number((request.body as { seasonId?: number } | null)?.seasonId ?? 0);
    db.prepare('UPDATE users SET season_intro_seen = 1, season_intro_season = ? WHERE id = ?').run(seasonId, user.id);
    return { ok: true };
  });

  // ---------- Anti-autoclicker captcha ----------

  app.post('/api/captcha', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    return issueCaptcha(user);
  });

  app.post('/api/captcha/solve', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    const body = request.body as { token?: string; answer?: string } | null;
    return solveCaptcha(user, typeof body?.token === 'string' ? body.token : '', typeof body?.answer === 'string' ? body.answer : '');
  });

  // ---------- Subscription tasks ----------

  app.get('/api/tasks', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    return { tasks: getTaskStates(user.id) };
  });

  app.post('/api/tasks/:id/check', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const id = (request.params as { id: string }).id;
    const body = request.body as { manual?: boolean } | null;
    const result = await checkSocialTask(user, id, body?.manual === true);
    if ('ok' in result && !result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  // ---------- Support chat (player side) ----------

  // Tickets carry a base64 photo (≤ 3 MB raw → ~4.2 MB): the raised body limit
  // is scoped to this one route, every other route keeps the 1 MB default
  app.post('/api/support/send', { bodyLimit: 8 * 1024 * 1024 }, async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const body = request.body as { text?: string; photo?: string } | null;
    const decoded = decodePhotoUpload(body?.photo);
    if (!decoded.ok) return reply.code(400).send({ error: decoded.error });
    const result = sendSupportMessage(user, typeof body?.text === 'string' ? body.text : '', decoded.data);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result.message;
  });

  app.get('/api/support/thread', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    return { messages: getSupportThread(user.id) };
  });

  app.post('/api/support/read', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    markSupportRead(user.id, 'player');
    return { ok: true };
  });

  app.get('/api/support/photo/:id', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const id = Number((request.params as { id: string }).id);
    const photo = Number.isInteger(id) ? getSupportPhoto(id) : null;
    if (!photo || (photo.userId !== user.id && user.tg_id !== config.adminTgId)) {
      return reply.code(404).send({ error: 'Фото не найдено' });
    }
    return reply
      .header('Content-Type', 'image/jpeg')
      .header('Cache-Control', 'private, max-age=86400')
      .send(photo.data);
  });

  app.post('/api/season/plates/sell-bulk', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const season = await requireSeason();
    if (!season) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    const su = getSeasonUser(user, season);
    if (!su) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    const body = request.body as { ids?: number[] } | null;
    const ids = Array.isArray(body?.ids) ? body!.ids!.map(Number).filter(Number.isFinite) : [];
    const result = sellBulk(su, ids, seasonStore(season.id));
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.post('/api/season/plates/:id/equip', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const season = await requireSeason();
    if (!season) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    const su = getSeasonUser(user, season);
    if (!su) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    const id = Number((request.params as { id: string }).id);
    const result = setEquip(su, id, true, seasonStore(season.id));
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.post('/api/season/plates/:id/unequip', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const season = await requireSeason();
    if (!season) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    const su = getSeasonUser(user, season);
    if (!su) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    const id = Number((request.params as { id: string }).id);
    const result = setEquip(su, id, false, seasonStore(season.id));
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.post('/api/season/collect', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const season = await requireSeason();
    if (!season) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    const su = getSeasonUser(user, season);
    if (!su) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    return collect(su, seasonStore(season.id));
  });

  app.post('/api/season/upgrades/:nodeId', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const season = await requireSeason();
    if (!season) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    const su = getSeasonUser(user, season);
    if (!su) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    const nodeId = (request.params as { nodeId: string }).nodeId;
    const result = buyUpgrade(su, nodeId, seasonStore(season.id));
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.get('/api/season/history', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const season = await requireSeason();
    if (!season) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    const su = getSeasonUser(user, season);
    if (!su) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    return { items: getHistory(su, 50, seasonStore(season.id)) };
  });

  app.post('/api/season/shop/invoice', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const season = await requireSeason();
    if (!season) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    getSeasonUser(user, season);
    const body = request.body as { itemId?: string } | null;
    const item = body?.itemId ? SHOP_ITEMS[body.itemId as ShopItemId] : undefined;
    if (!item) return reply.code(400).send({ error: 'Предмет не найден' });
    const bot = getBot();
    if (!bot) return reply.code(503).send({ error: 'Платежи недоступны' });
    const price = discountedPrice(seasonPriceStars(item), discountPercentFor(`item:${item.id}`));
    const url = await bot.api.createInvoiceLink(
      item.name.slice(0, 32),
      item.description.slice(0, 255),
      `season:${item.id}:${user.tg_id}`,
      '',
      'XTR',
      [{ label: item.name.slice(0, 32), amount: price }],
    );
    return { url, price };
  });

  app.post('/api/season/shop/dev-buy', async (request, reply) => {
    if (!config.devMode) return reply.code(403).send({ error: 'Доступно только в dev-режиме' });
    const user = (request as unknown as { user: UserRow }).user;
    const season = await requireSeason();
    if (!season) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    getSeasonUser(user, season);
    const body = request.body as { itemId?: string } | null;
    const itemId = body?.itemId as ShopItemId | undefined;
    if (!itemId || !SHOP_ITEMS[itemId]) return reply.code(400).send({ error: 'Предмет не найден' });
    grantItem(user.id, itemId, 1, seasonStore(season.id));
    return { items: getOwnedItems(user.id, seasonStore(season.id)) };
  });

  app.post('/api/season/items/:itemId/activate', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const season = await requireSeason();
    if (!season) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    const su = getSeasonUser(user, season);
    if (!su) return reply.code(400).send({ error: 'Розыгрыш не активен' });
    const itemId = (request.params as { itemId: string }).itemId as ShopItemId;
    // «Прокрутка колеса» — не бафф: активация пополняет счётчик прокруток
    if (itemId === 'wheel_spin') {
      const wheel = activateWheelSpin(su, seasonStore(season.id));
      if (!wheel.ok) return reply.code(400).send({ error: wheel.error });
      return { buffs: getActiveBuffs(su.id, seasonStore(season.id)), items: wheel.items };
    }
    const result = activateItem(su, itemId, seasonStore(season.id));
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  // ---------- Admin panel (bot owner only) ----------

  app.addHook('preHandler', async (request, reply) => {
    if (!request.url.startsWith('/api/admin/')) return;
    const user = (request as unknown as { user?: UserRow }).user;
    if (!user || user.tg_id !== config.adminTgId) {
      await reply.code(403).send({ error: 'Доступ только для администратора' });
    }
  });

  app.get('/api/admin/stats', async () => {
    return adminStats();
  });

  app.get('/api/admin/promos', async () => {
    return { promos: listPromos() };
  });

  app.post('/api/admin/promos', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const body = request.body as AdminPromoCreateInput | null;
    const result = createPromo(user.id, body ?? { kind: 'money', amount: 0 });
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result.promo;
  });

  app.delete('/api/admin/promos/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const result = deletePromo(id);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.get('/api/admin/discounts', async () => ({ discounts: listAdminDiscounts() }));

  app.post('/api/admin/discounts', async (request, reply) => {
    const body = request.body as { target?: string; percent?: number; endsAt?: number | null } | null;
    const result = upsertDiscount(
      (body?.target ?? '') as Parameters<typeof upsertDiscount>[0],
      Number(body?.percent),
      body?.endsAt != null ? Number(body.endsAt) : null,
    );
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return { discounts: listAdminDiscounts() };
  });

  app.delete('/api/admin/discounts/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const result = deleteDiscount(id);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return { discounts: listAdminDiscounts() };
  });

  app.get('/api/admin/find-user', async (request, reply) => {
    const q = request.query as { username?: string };
    const player = findPlayerByUsername(q.username ?? '');
    if (!player) return reply.code(404).send({ error: 'Игрок с таким юзернеймом не найден' });
    return player;
  });

  app.post('/api/admin/reset-account', async (request, reply) => {
    const body = request.body as { username?: string } | null;
    const result = resetPlayerProgress(body?.username ?? '');
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result.result;
  });

  app.post('/api/admin/reset-all', async (request, reply) => {
    const body = request.body as { confirm?: boolean } | null;
    if (body?.confirm !== true) return reply.code(400).send({ error: 'Требуется подтверждение' });
    return resetAllPlayersProgress();
  });

  app.post('/api/admin/broadcast', async (request, reply) => {
    const body = request.body as { text?: string; attachButton?: boolean; mediaId?: number } | null;
    const text = (body?.text ?? '').trim();
    const mediaId = Number(body?.mediaId);
    const hasMedia = Number.isInteger(mediaId) && mediaId > 0;
    // with media the text becomes the caption — Telegram caps it at 1024
    if (hasMedia && text.length > 1024) {
      return reply.code(400).send({ error: 'С фото/видео текст — подпись до 1024 символов' });
    }
    if (!hasMedia && (text.length < 1 || text.length > 3500)) {
      return reply.code(400).send({ error: 'Текст рассылки: от 1 до 3500 символов' });
    }
    try {
      if (hasMedia) {
        // media is one-shot: consumed by the broadcast, nothing stays attached
        const media = consumeBroadcastMedia(mediaId);
        if (!media) return reply.code(400).send({ error: 'Медиа не найдено — прикрепи заново' });
        return await broadcastMedia(media.kind, media.fileId, text, body?.attachButton === true);
      }
      return await broadcastText(text, body?.attachButton === true);
    } catch (e) {
      return reply.code(503).send({ error: e instanceof Error ? e.message : 'Рассылка недоступна' });
    }
  });

  app.get('/api/admin/templates', async () => {
    return { templates: listTemplates() };
  });

  app.post('/api/admin/templates', async (request, reply) => {
    const body = request.body as { text?: string; attachButton?: boolean } | null;
    const result = createTemplate(body?.text ?? '', body?.attachButton === true);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result.template;
  });

  app.delete('/api/admin/templates/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const result = deleteTemplate(id);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.get('/api/admin/schedule', async () => {
    return { schedule: getSchedule() };
  });

  app.post('/api/admin/schedule', async (request, reply) => {
    const body = request.body as { text?: string; timeHm?: string; enabled?: boolean } | null;
    const result = setSchedule(body?.text ?? '', body?.timeHm ?? '', body?.enabled === true);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return { schedule: getSchedule() };
  });

  // ---------- Season admin ----------

  app.post('/api/admin/season/start', async (request, reply) => {
    const body = request.body as { durationDays?: number } | null;
    const result = startSeason(Math.round(body?.durationDays ?? 7));
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return adminSeasonState();
  });

  app.post('/api/admin/season/finish', async (request, reply) => {
    const body = request.body as { confirm?: boolean } | null;
    if (body?.confirm !== true) return reply.code(400).send({ error: 'Требуется подтверждение' });
    const season = getActiveSeason();
    if (!season) return reply.code(400).send({ error: 'Нет активного розыгрыша' });
    const result = await finishSeason(season.id);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return adminSeasonState();
  });

  app.get('/api/admin/season/state', async () => adminSeasonState());

  app.post('/api/admin/season/prizes', async (request, reply) => {
    const body = request.body as { t1?: number | null; t2?: number | null; t3?: number | null } | null;
    const result = setSeasonPrizes(body?.t1 ?? null, body?.t2 ?? null, body?.t3 ?? null);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return adminSeasonState();
  });

  app.get('/api/admin/season/suspicious', async () => {
    const season = getActiveSeason();
    return { accounts: season ? listSuspicious(season.id) : [] };
  });

  app.post('/api/admin/season/reset-user', async (request, reply) => {
    const body = request.body as { userId?: number } | null;
    const result = resetSeasonUser(Math.round(body?.userId ?? 0));
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.post('/api/admin/season/flags/:id/dismiss', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const result = dismissFlag(id);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.get('/api/admin/season/history', async () => ({ seasons: seasonHistory() }));

  app.post('/api/admin/season/history/delete', async (request, reply) => {
    const body = request.body as { seasonId?: number } | null;
    const result = deleteSeasonHistory(Math.round(Number(body?.seasonId)));
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.post('/api/admin/season/history/clear', async (request, reply) => {
    const body = request.body as { confirm?: boolean } | null;
    if (body?.confirm !== true) return reply.code(400).send({ error: 'Требуется подтверждение' });
    return clearSeasonHistory();
  });

  app.get('/api/admin/season/find-user', async (request, reply) => {
    const q = request.query as { username?: string };
    const player = findSeasonPlayer(q.username ?? '');
    if (!player) return reply.code(404).send({ error: 'Игрок с таким юзернеймом не найден' });
    return player;
  });

  // ---------- Pass admin ----------

  app.get('/api/admin/pass', async () => adminPassState());

  app.post('/api/admin/pass', async (request, reply) => {
    const body = request.body as { draftId?: number; name?: string; startsAt?: number; endsAt?: number; premiumPriceStars?: number } | null;
    const result = savePassDraft(body ?? {});
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return adminPassState();
  });

  app.post('/api/admin/pass/:id/reward', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const body = request.body as { level?: number; track?: string; kind?: string | null; value?: string | null } | null;
    const track: PassTrack = body?.track === 'premium' ? 'premium' : 'free';
    const kind = body?.kind === null || body?.kind === undefined ? null : body.kind === 'money' ? 'money' : 'item';
    const result = setPassReward(id, Math.round(Number(body?.level)), track, kind, body?.value ?? null);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return adminPassState();
  });

  app.post('/api/admin/pass/launch', async (request, reply) => {
    const body = request.body as { draftId?: number; confirm?: boolean } | null;
    if (body?.confirm !== true) return reply.code(400).send({ error: 'Требуется подтверждение' });
    const res = launchPass(Math.round(Number(body.draftId)));
    if (!res.ok) return reply.code(400).send({ error: res.error });
    notifyPassStart(res.pass);
    return adminPassState();
  });

  app.post('/api/admin/pass/finish', async (request, reply) => {
    const body = request.body as { confirm?: boolean } | null;
    if (body?.confirm !== true) return reply.code(400).send({ error: 'Требуется подтверждение' });
    const res = finishActivePass();
    if (!res.ok) return reply.code(400).send({ error: res.error });
    return adminPassState();
  });

  app.delete('/api/admin/pass/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const res = deleteDraft(id);
    if (!res.ok) return reply.code(400).send({ error: res.error });
    return adminPassState();
  });

  app.post('/api/admin/pass/:id/duplicate', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const res = duplicatePass(id);
    if (!res.ok) return reply.code(400).send({ error: res.error });
    return adminPassState();
  });

  // ---------- Support chat (admin side) ----------

  app.get('/api/admin/support/threads', async () => listSupportThreads());

  app.get('/api/admin/support/unread', async () => ({ unread: countUnreadSupport() }));

  app.get('/api/admin/support/thread/:userId', async (request, reply) => {
    const userId = Number((request.params as { userId: string }).userId);
    const exists = Number.isInteger(userId)
      ? db.prepare('SELECT 1 FROM support_messages WHERE user_id = ? LIMIT 1').get(userId)
      : undefined;
    if (!exists) return reply.code(404).send({ error: 'Обращение не найдено' });
    return { messages: getSupportThread(userId) };
  });

  app.post('/api/admin/support/thread/:userId/reply', async (request, reply) => {
    const userId = Number((request.params as { userId: string }).userId);
    const body = request.body as { text?: string } | null;
    const result = replySupport(userId, typeof body?.text === 'string' ? body.text : '');
    if (!result.ok) return reply.code(400).send({ error: result.error });
    markSupportRead(userId, 'admin');
    return result.message;
  });

  app.post('/api/admin/support/thread/:userId/read', async (request) => {
    const userId = Number((request.params as { userId: string }).userId);
    markSupportRead(userId, 'admin');
    return { ok: true };
  });

  // ---------- Captcha flags (anti-clicker) ----------

  app.get('/api/admin/captcha/flags', async () => ({ flags: listCaptchaFlags() }));

  app.post('/api/admin/captcha/force', async (request, reply) => {
    const body = request.body as { userId?: number } | null;
    const result = forceCaptcha(Math.round(Number(body?.userId)));
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });

  app.post('/api/admin/captcha/flags/:id/dismiss', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const result = Number.isInteger(id) ? dismissCaptchaFlag(id) : { ok: false as const, error: 'Флаг не найден' };
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });
}
