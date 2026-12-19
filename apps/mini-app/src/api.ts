import { getInitData } from './telegram';
import type {
  ActiveBuff,
  AdminBroadcastResult,
  AdminDiscountInfo,
  AdminPassState,
  AdminPlayerPreview,
  AdminPromoCreateInput,
  AdminResetResult,
  AdminStats,
  BroadcastMediaInfo,
  BroadcastMediaKind,
  BroadcastScheduleInfo,
  BroadcastTemplateInfo,
  GameState,
  HistoryItem,
  LeaderboardEntry,
  MarketFilters,
  MarketListing,
  OwnedItem,
  PassScreenData,
  PassTrack,
  PromoCodeInfo,
  PromoRedeemResult,
  PublicPlayerProfile,
  SeasonAdminPlayerPreview,
  SeasonAdminState,
  SeasonGameState,
  SeasonHistoryEntry,
  SeasonPublicInfo,
  SeasonSuspiciousAccount,
  CaptchaFlagInfo,
  CaptchaIssueResult,
  CaptchaSolveResult,
  SocialTaskCheckResult,
  SocialTaskId,
  SocialTaskState,
  ShopItemId,
  SpinResult,
  SupportMessageInfo,
  SupportThreadInfo,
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
  if (!res.ok) {
    const err = new Error(data?.error ?? `HTTP ${res.status}`) as Error & Record<string, unknown>;
    // allowlist: only known extra flags ride on the error object
    if (data && (data as { captchaRequired?: unknown }).captchaRequired === true) {
      err.captchaRequired = true;
    }
    throw err;
  }
  return data;
}

/** Binary fetch with the session header (photos can't ride in <img src>) → object URL */
async function requestObjectUrl(path: string): Promise<string> {
  const res = await fetch(path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return URL.createObjectURL(await res.blob());
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type ApiMode = 'main' | 'season';

let apiMode: ApiMode = 'main';

export function setApiMode(mode: ApiMode): void {
  apiMode = mode;
}

export function getApiMode(): ApiMode {
  return apiMode;
}

/** Game endpoints route to the active mode; admin/market/promo/auth stay fixed */
function pfx(path: string): string {
  // '/api/state' → '/api/season/state' (replace, not prepend — paths are full)
  return apiMode === 'season' ? path.replace('/api/', '/api/season/') : path;
}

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
  state: () => request<GameState | SeasonGameState | null>(pfx('/api/state')),
  spin: (count: number) => request<SpinResult>(pfx('/api/spin'), 'POST', { count }),
  sell: (id: number) => request<{ balance: number }>(pfx(`/api/plates/${id}/sell`), 'POST'),
  sellBulk: (ids: number[]) =>
    request<{ sold: number; total: number; balance: number }>(pfx('/api/plates/sell-bulk'), 'POST', { ids }),
  equip: (id: number) => request<{ ok: boolean }>(pfx(`/api/plates/${id}/equip`), 'POST'),
  unequip: (id: number) => request<{ ok: boolean }>(pfx(`/api/plates/${id}/unequip`), 'POST'),
  collect: () => request<{ collected: number; balance: number }>(pfx('/api/collect'), 'POST'),
  upgrade: (nodeId: string) =>
    request<{ purchased: string[]; balance: number }>(pfx(`/api/upgrades/${nodeId}`), 'POST'),
  leaderboard: () =>
    request<{ entries: (LeaderboardEntry & { prizeGiftName?: string | null })[] }>(pfx('/api/leaderboard')),
  history: () => request<{ items: HistoryItem[] }>(pfx('/api/history')),
  claimDaily: () =>
    request<{ reward: number; day: number; balance: number }>('/api/daily', 'POST'),
  shopInvoice: (itemId: string) =>
    request<{ url: string; price?: number }>(pfx('/api/shop/invoice'), 'POST', { itemId }),
  wheelSpin: () =>
    request<{ url: string | null; itemId: ShopItemId; price: number }>(pfx('/api/shop/wheel'), 'POST', {}),
  devBuy: (itemId: string) => request<{ items: OwnedItem[] }>(pfx('/api/shop/dev-buy'), 'POST', { itemId }),
  giftLookup: (username: string) =>
    request<{ id: number; username: string }>('/api/gift/lookup', 'POST', { username }),
  giftInvoice: (itemId: string, recipientId: number) =>
    request<{ url: string; price: number }>('/api/gift/invoice', 'POST', { itemId, recipientId }),
  giftDev: (itemId: string, recipientId: number) =>
    request<{ ok: boolean }>('/api/gift/dev', 'POST', { itemId, recipientId }),
  activateItem: (itemId: string) =>
    request<{ buffs: ActiveBuff[]; items: OwnedItem[] }>(pfx(`/api/items/${itemId}/activate`), 'POST'),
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
  adminResetAll: () => request<{ players: number }>('/api/admin/reset-all', 'POST', { confirm: true }),
  adminBroadcast: (text: string, attachButton: boolean, mediaId?: number) =>
    request<AdminBroadcastResult>('/api/admin/broadcast', 'POST', {
      text,
      attachButton,
      ...(mediaId ? { mediaId } : {}),
    }),
  adminBroadcastMediaUpload: (kind: BroadcastMediaKind, data: string) =>
    request<BroadcastMediaInfo>('/api/admin/broadcast/media', 'POST', { kind, data }),
  adminTemplates: () => request<{ templates: BroadcastTemplateInfo[] }>('/api/admin/templates'),
  adminCreateTemplate: (text: string, attachButton: boolean) =>
    request<BroadcastTemplateInfo>('/api/admin/templates', 'POST', { text, attachButton }),
  adminDeleteTemplate: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/templates/${id}`, 'DELETE'),
  adminSchedule: () =>
    request<{ schedule: BroadcastScheduleInfo | null }>('/api/admin/schedule'),
  adminSetSchedule: (text: string, timeHm: string, enabled: boolean) =>
    request<{ schedule: BroadcastScheduleInfo | null }>('/api/admin/schedule', 'POST', { text, timeHm, enabled }),
  seasonPublic: () => request<SeasonPublicInfo>('/api/season/public'),
  adminSeasonState: () => request<SeasonAdminState>('/api/admin/season/state'),
  adminSeasonStart: (durationDays: number) =>
    request<SeasonAdminState>('/api/admin/season/start', 'POST', { durationDays }),
  adminSeasonFinish: () => request<SeasonAdminState>('/api/admin/season/finish', 'POST', { confirm: true }),
  adminSeasonSetPrizes: (t1: number | null, t2: number | null, t3: number | null) =>
    request<SeasonAdminState>('/api/admin/season/prizes', 'POST', { t1, t2, t3 }),
  adminSeasonSuspicious: () =>
    request<{ accounts: SeasonSuspiciousAccount[] }>('/api/admin/season/suspicious'),
  adminSeasonResetUser: (userId: number) =>
    request<{ ok: boolean }>('/api/admin/season/reset-user', 'POST', { userId }),
  adminSeasonDismissFlag: (flagId: number) =>
    request<{ ok: boolean }>(`/api/admin/season/flags/${flagId}/dismiss`, 'POST'),
  adminSeasonHistory: () => request<{ seasons: SeasonHistoryEntry[] }>('/api/admin/season/history'),
  adminSeasonDeleteHistory: (seasonId: number) =>
    request<{ removed: number }>('/api/admin/season/history/delete', 'POST', { seasonId }),
  adminSeasonClearHistory: () => request<{ removed: number }>('/api/admin/season/history/clear', 'POST', { confirm: true }),
  tutorialDone: () => request<{ ok: boolean }>('/api/tutorial/done', 'POST', {}),
  tutorialReplay: () => request<{ ok: boolean }>('/api/tutorial/replay', 'POST', {}),
  tutorialStep: (step: number) => request<{ ok: boolean; step: number }>('/api/tutorial/step', 'POST', { step }),
  adminSeasonFindUser: (username: string) =>
    request<SeasonAdminPlayerPreview>(`/api/admin/season/find-user?username=${encodeURIComponent(username)}`),
  seasonIntroSeen: (seasonId: number) => request<{ ok: boolean }>('/api/season/intro-seen', 'POST', { seasonId }),
  captchaIssue: () => request<CaptchaIssueResult>('/api/captcha', 'POST', {}),
  captchaSolve: (token: string, answer: string) =>
    request<CaptchaSolveResult>('/api/captcha/solve', 'POST', { token, answer }),
  tasks: () => request<{ tasks: SocialTaskState[] }>('/api/tasks'),
  checkTask: (id: SocialTaskId, manual: boolean) =>
    request<SocialTaskCheckResult>(`/api/tasks/${id}/check`, 'POST', { manual }),
  supportSend: (text: string, photo: string | null) =>
    request<SupportMessageInfo>('/api/support/send', 'POST', { text, photo }),
  supportThread: () => request<{ messages: SupportMessageInfo[] }>('/api/support/thread'),
  supportRead: () => request<{ ok: boolean }>('/api/support/read', 'POST', {}),
  supportPhotoUrl: (id: number) => requestObjectUrl(`/api/support/photo/${id}`),
  adminSupportThreads: () => request<{ threads: SupportThreadInfo[]; unread: number }>('/api/admin/support/threads'),
  adminSupportUnread: () => request<{ unread: number }>('/api/admin/support/unread'),
  adminSupportThread: (userId: number) => request<{ messages: SupportMessageInfo[] }>(`/api/admin/support/thread/${userId}`),
  adminSupportReply: (userId: number, text: string) =>
    request<SupportMessageInfo>(`/api/admin/support/thread/${userId}/reply`, 'POST', { text }),
  adminSupportRead: (userId: number) => request<{ ok: boolean }>(`/api/admin/support/thread/${userId}/read`, 'POST', {}),
  adminCaptchaFlags: () => request<{ flags: CaptchaFlagInfo[] }>('/api/admin/captcha/flags'),
  adminCaptchaForce: (userId: number) => request<{ ok: boolean }>('/api/admin/captcha/force', 'POST', { userId }),
  adminCaptchaDismissFlag: (id: number) => request<{ ok: boolean }>(`/api/admin/captcha/flags/${id}/dismiss`, 'POST', {}),
  // Battle pass / discounts / playtime: main mode only, never routed via pfx
  passScreen: () => request<PassScreenData>('/api/pass'),
  passSeen: () => request<{ ok: boolean }>('/api/pass/seen', 'POST', {}),
  passClaim: (level: number, track: PassTrack) =>
    request<{ ok: boolean }>('/api/pass/claim', 'POST', { level, track }),
  passPremiumInvoice: () => request<{ url: string; price: number }>('/api/pass/premium-invoice', 'POST', {}),
  passPremiumDev: () => request<{ ok: boolean }>('/api/pass/premium-dev', 'POST', {}),
  passGiftInvoice: (recipientId: number) =>
    request<{ url: string; price: number }>('/api/pass/gift-invoice', 'POST', { recipientId }),
  passGiftDev: (recipientId: number) =>
    request<{ ok: boolean }>('/api/pass/gift-dev', 'POST', { recipientId }),
  playtime: () => request<{ ok: boolean }>('/api/presence/playtime', 'POST', {}),
  questClaim: (id: string) => request<{ ok: boolean; xp: number }>('/api/quests/claim', 'POST', { id }),
  adminPass: () => request<AdminPassState>('/api/admin/pass'),
  adminSavePassDraft: (input: { draftId?: number; name?: string; startsAt?: number; endsAt?: number; premiumPriceStars?: number }) =>
    request<AdminPassState>('/api/admin/pass', 'POST', input),
  adminSetPassReward: (
    passId: number,
    level: number,
    track: PassTrack,
    kind: 'money' | 'item' | null,
    value: string | null,
  ) => request<AdminPassState>(`/api/admin/pass/${passId}/reward`, 'POST', { level, track, kind, value }),
  adminLaunchPass: (draftId: number) =>
    request<AdminPassState>('/api/admin/pass/launch', 'POST', { draftId, confirm: true }),
  adminDeletePassDraft: (draftId: number) =>
    request<AdminPassState>(`/api/admin/pass/${draftId}`, 'DELETE'),
  adminDuplicatePass: (sourceId: number) =>
    request<AdminPassState>(`/api/admin/pass/${sourceId}/duplicate`, 'POST', {}),
  adminFinishPass: () => request<AdminPassState>('/api/admin/pass/finish', 'POST', { confirm: true }),
  adminDiscounts: () => request<{ discounts: AdminDiscountInfo[] }>('/api/admin/discounts'),
  adminUpsertDiscount: (target: string, percent: number, endsAt: number | null) =>
    request<{ discounts: AdminDiscountInfo[] }>('/api/admin/discounts', 'POST', { target, percent, endsAt }),
  adminDeleteDiscount: (id: number) =>
    request<{ discounts: AdminDiscountInfo[] }>(`/api/admin/discounts/${id}`, 'DELETE'),
};
