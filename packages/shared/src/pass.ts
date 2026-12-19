import { SHOP_ITEMS, type ShopItemId } from './shop';
import { formatMoney } from './economy';

export const XP_PER_LEVEL = 1000;
export const MAX_PASS_LEVEL = 50;

export type PassRewardKind = 'money' | 'item';
export type PassTrack = 'free' | 'premium';

/** value: money amount (₽) or ShopItemId — stored as TEXT in the DB */
export interface PassRewardDef {
  kind: PassRewardKind;
  value: string;
}

export interface PassLevelRewards {
  level: number;
  free: PassRewardDef | null;
  premium: PassRewardDef | null;
}

export interface PassInfo {
  id: number;
  name: string;
  startsAt: number;
  endsAt: number;
  premiumPriceStars: number;
}

export interface AdminPassInfo extends PassInfo {
  status: 'draft' | 'active' | 'finished';
  premiumBuyers: number;
}

export interface AdminPassFull extends AdminPassInfo {
  levels: PassLevelRewards[];
}

export interface AdminPassState {
  current: AdminPassFull | null;
  /** Unlaunched drafts — the admin can prepare several passes ahead */
  drafts: AdminPassFull[];
}

export interface PassQuestState {
  id: string;
  title: string;
  icon: string;
  xp: number;
  target: number;
  progress: number;
  completed: boolean;
  /** XP already claimed by the player (completed quests wait for the claim) */
  claimed: boolean;
}

/** Full payload for GET /api/pass */
export interface PassScreenData {
  pass: PassInfo | null;
  premium: boolean;
  /** current premium price incl. discount + the original for the strikethrough */
  premiumPrice: number;
  premiumOriginal: number;
  xp: number;
  level: number;
  levels: PassLevelRewards[];
  /** "level:track" strings already claimed by this player */
  claimed: string[];
  quests: { daily: PassQuestState[]; weekly: PassQuestState[] };
  streak: number;
  /** ms until the daily / weekly quests rotate (server clock) */
  questsResetIn: { daily: number; weekly: number };
}

export function passLevelFromXp(xp: number): number {
  if (xp <= 0) return 1;
  return Math.min(Math.floor(xp / XP_PER_LEVEL) + 1, MAX_PASS_LEVEL);
}

export function rewardIcon(reward: PassRewardDef): string {
  if (reward.kind === 'money') return '💰';
  return SHOP_ITEMS[reward.value as ShopItemId]?.icon ?? '🎁';
}

export function rewardLabel(reward: PassRewardDef): string {
  if (reward.kind === 'money') return formatMoney(Number(reward.value));
  return SHOP_ITEMS[reward.value as ShopItemId]?.name ?? reward.value;
}

/** Second line under the tile icon: buff duration / guarantee hint; money has none */
export function rewardSub(reward: PassRewardDef): string | null {
  if (reward.kind === 'money') return null;
  const item = SHOP_ITEMS[reward.value as ShopItemId];
  if (!item) return null;
  if (item.category === 'guarantee') return 'след. крутка';
  if (item.id === 'wheel_spin') return 'колесо';
  if (item.durationMs) return `${item.durationMs / 60_000} мин`;
  return null;
}
