import type { FastifyInstance } from 'fastify';
import type { UserRow } from './db/index.js';
import { db } from './db/index.js';
import {
  getOrCreateUser,
  signSession,
  validateInitData,
  verifySession,
} from './auth.js';
import {
  buyUpgrade,
  claimDaily,
  collect,
  getHistory,
  getLeaderboard,
  getState,
  sellBulk,
  sellPlate,
  setEquip,
  spin,
} from './game.js';
import { config } from './config.js';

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

  app.post('/api/plates/sell-bulk', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const body = request.body as { ids?: number[] } | null;
    const ids = Array.isArray(body?.ids) ? body!.ids!.map(Number).filter(Number.isFinite) : [];
    const result = sellBulk(user, ids);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });
}
