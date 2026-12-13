import { getInitData } from './telegram';
import type {
  ActiveBuff,
  AdminBroadcastResult,
  AdminPlayerPreview,
  AdminPromoCreateInput,
  AdminResetResult,
  AdminStats,
  BroadcastScheduleInfo,
  BroadcastTemplateInfo,
  GameState,
  HistoryItem,
  LeaderboardEntry,
  MarketFilters,
  MarketListing,
  OwnedItem,
  PromoCodeInfo,
  PromoRedeemResult,
  PublicPlayerProfile,
  SpinResult,
} from '@burnomer/shared';


const TOKEN_KEY = 'burnomer_token';

let token: string | null = sessionStorage.getItem(TOKEN_KEY);

async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: {
      // Content-Type only when there IS a body: Fastify rejects empty JSON bodies
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
  return data;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function authenticate(): Promise<void> {
  if (token) {
    try {
      await request('/api/state');
      return;
    } catch {
      token = null;
      sessionStorage.removeItem(TOKEN_KEY);
    }
  }
  const initData = getInitData() || 'dev';
  // Retry a few times in case the dev server is still starting
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await request<{ token: string }>('/api/auth', 'POST', { initData });
      token = res.token;
      sessionStorage.setItem(TOKEN_KEY, res.token);
      return;
    } catch (e) {
      lastError = e;
      await sleep(900);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Auth failed');
}

export const api = {
  state: () => request<GameState>('/api/state'),
  spin: (count: number) => request<SpinResult>('/api/spin', 'POST', { count }),
  sell: (id: number) => request<{ balance: number }>(`/api/plates/${id}/sell`, 'POST'),
  sellBulk: (ids: number[]) =>
    request<{ sold: number; total: number; balance: number }>('/api/plates/sell-bulk', 'POST', { ids }),
  equip: (id: number) => request<{ ok: boolean }>(`/api/plates/${id}/equip`, 'POST'),
  unequip: (id: number) => request<{ ok: boolean }>(`/api/plates/${id}/unequip`, 'POST'),
  collect: () => request<{ collected: number; balance: number }>('/api/collect', 'POST'),
  upgrade: (nodeId: string) =>
    request<{ purchased: string[]; balance: number }>(`/api/upgrades/${nodeId}`, 'POST'),
  leaderboard: () => request<{ entries: LeaderboardEntry[] }>('/api/leaderboard'),
  history: () => request<{ items: HistoryItem[] }>('/api/history'),
  claimDaily: () =>
    request<{ reward: number; day: number; balance: number }>('/api/daily', 'POST'),
  shopInvoice: (itemId: string) => request<{ url: string }>('/api/shop/invoice', 'POST', { itemId }),
  devBuy: (itemId: string) => request<{ items: OwnedItem[] }>('/api/shop/dev-buy', 'POST', { itemId }),
  activateItem: (itemId: string) =>
    request<{ buffs: ActiveBuff[]; items: OwnedItem[] }>(`/api/items/${itemId}/activate`, 'POST'),
  market: (filters: MarketFilters) => {
    const q = new URLSearchParams();
    if (filters.rarities?.length) q.set('rarity', filters.rarities.join(','));
    if (filters.priceMin != null) q.set('priceMin', String(filters.priceMin));
    if (filters.priceMax != null) q.set('priceMax', String(filters.priceMax));
    if (filters.sort) q.set('sort', filters.sort);
    return request<{ items: MarketListing[] }>(`/api/market${q.size ? `?${q}` : ''}`);
  },
  marketList: (plateId: number, price: number) =>
    request<{ ok: boolean }>('/api/market/list', 'POST', { plateId, price }),
  marketCancel: (listingId: number) => request<{ ok: boolean }>(`/api/market/${listingId}/cancel`, 'POST'),
  marketBuy: (listingId: number) =>
    request<{ ok: boolean; balance: number }>(`/api/market/${listingId}/buy`, 'POST'),
  playerProfile: (userId: number) => request<PublicPlayerProfile>(`/api/players/${userId}`),
  redeemPromo: (code: string) =>
    request<PromoRedeemResult>('/api/promo/redeem', 'POST', { code }),
  adminStats: () => request<AdminStats>('/api/admin/stats'),
  adminPromos: () => request<{ promos: PromoCodeInfo[] }>('/api/admin/promos'),
  adminCreatePromo: (input: AdminPromoCreateInput) =>
    request<PromoCodeInfo>('/api/admin/promos', 'POST', input),
  adminDeletePromo: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/promos/${id}`, 'DELETE'),
  adminFindUser: (username: string) =>
    request<AdminPlayerPreview>(`/api/admin/find-user?username=${encodeURIComponent(username)}`),
  adminResetAccount: (username: string) =>
    request<AdminResetResult>('/api/admin/reset-account', 'POST', { username }),
  adminBroadcast: (text: string, attachButton: boolean) =>
    request<AdminBroadcastResult>('/api/admin/broadcast', 'POST', { text, attachButton }),
  adminTemplates: () => request<{ templates: BroadcastTemplateInfo[] }>('/api/admin/templates'),
  adminCreateTemplate: (text: string, attachButton: boolean) =>
    request<BroadcastTemplateInfo>('/api/admin/templates', 'POST', { text, attachButton }),
  adminDeleteTemplate: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/templates/${id}`, 'DELETE'),
  adminSchedule: () =>
    request<{ schedule: BroadcastScheduleInfo | null }>('/api/admin/schedule'),
  adminSetSchedule: (text: string, timeHm: string, enabled: boolean) =>
    request<{ schedule: BroadcastScheduleInfo | null }>('/api/admin/schedule', 'POST', { text, timeHm, enabled }),
};
