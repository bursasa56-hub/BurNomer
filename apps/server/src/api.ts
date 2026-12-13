import type { FastifyInstance } from 'fastify';
import type { UserRow } from './db/index.js';
import { db } from './db/index.js';
import { SHOP_ITEMS, RARITY_ORDER, type MarketFilters, type MarketSort, type Rarity, type ShopItemId } from '@burnomer/shared';
import {
  getOrCreateUser,
  signSession,
  validateInitData,
  verifySession,
} from './auth.js';
import {
  activateItem,
  buyUpgrade,
  claimDaily,
  collect,
  findPlayerByUsername,
  getHistory,
  getLeaderboard,
  getOwnedItems,
  getState,
  grantItem,
  resetPlayerProgress,
  sellBulk,
  sellPlate,
  setEquip,
  spin,
} from './game.js';
import { buyListing, cancelListing, getPlayerProfile, getMarket, listPlate } from './market.js';
import { getBot, broadcastText } from './notify.js';
import { adminStats, createPromo, createTemplate, deletePromo, deleteTemplate, listPromos, listTemplates, redeemPromo } from './promo.js';
import { getSchedule, setSchedule } from './scheduler.js';
import { config } from './config.js';
import type { AdminPromoCreateInput } from '@burnomer/shared';

export interface AuthedRequest extends FastifyInstance {
  user?: UserRow;
}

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
    const user = getOrCreateUser(tgUser.id, tgUser.username ?? null);
    return { token: signSession(user.id), userId: user.id };
  });

  app.addHook('preHandler', async (request, reply) => {
    if (!request.url.startsWith('/api/') || request.url === '/api/auth' || request.url === '/api/leaderboard') {
      return;
    }
    const user = getUserFromRequest(request);
    if (!user) {
      await reply.code(401).send({ error: 'Требуется авторизация' });
    } else {
      (request as unknown as { user: UserRow }).user = user;
    }
  });

  app.get('/api/state', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    return getState(user);
  });

  app.post('/api/spin', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const body = request.body as { count?: number } | null;
    const result = spin(user, Math.round(body?.count ?? 1));
    if (!result.ok) return reply.code(400).send({ error: result.error });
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

  app.post('/api/daily', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const result = claimDaily(user);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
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
    // Stars invoices: empty provider_token, currency XTR
    const url = await bot.api.createInvoiceLink(
      item.name.slice(0, 32),
      item.description.slice(0, 255),
      `item:${item.id}:${user.tg_id}`,
      '',
      'XTR',
      [{ label: item.name.slice(0, 32), amount: item.priceStars }],
    );
    return { url };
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

  app.post('/api/items/:itemId/activate', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const itemId = (request.params as { itemId: string }).itemId as ShopItemId;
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

  app.post('/api/admin/broadcast', async (request, reply) => {
    const body = request.body as { text?: string; attachButton?: boolean } | null;
    const text = (body?.text ?? '').trim();
    if (text.length < 1 || text.length > 3500) {
      return reply.code(400).send({ error: 'Текст рассылки: от 1 до 3500 символов' });
    }
    try {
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
}
