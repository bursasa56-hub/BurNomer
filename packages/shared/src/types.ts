import type { GeneratedPlate } from './plate';
import type { PlayerStats } from './upgrades';
import type { DailyRewardState } from './daily';
import type { ActiveBuff, OwnedItem, ShopItemId } from './shop';
import type { CaptchaState } from './captcha';
import type { DiscountInfo } from './discounts';

/** Outcome of a single spin row in history. `auto_sold` — legacy rows
 *  from before the auto-sell feature was removed */
export type SpinOutcome = 'kept' | 'auto_sold';

/** Plate as stored in DB / sent to client */
export interface PlateRecord {
  id: number;
  userId: number;
  chars: string;
  region: string;
  rarity: string;
  quality: number;
  price: number;
  equipped: boolean;
  createdAt: number;
}

export interface PublicPlate {
  id: number;
  chars: string;
  region: string;
  rarity: string;
  quality: number;
  price: number;
  equipped: boolean;
  incomePerHour: number;
  createdAt: number;
}

export interface PublicUser {
  id: number;
  tgId: number;
  username: string | null;
  balance: number;
  pendingIncome: number;
  stats: PlayerStats;
  totalSold: number;
  spins: number;
  level: number;
  /** Pass XP raw counter (1000 XP = 1 pass level) */
  passXp: number;
  /** Bot owner — sees the admin panel */
  isAdmin: boolean;
  /** Last free (broke-safety-net) spin time — drives the 10 min cooldown */
  lastFreeSpinAt: number | null;
  /** Onboarding tutorial completed */
  tutorialDone: boolean;
  /** Onboarding progress: 0 = not started, 1..6 = current step, 7 = finished */
  tutorialStep: number;
  /** The one-time «what is the raffle» intro was already shown */
  seasonIntroSeen: boolean;
  /** Id of the season whose intro was last dismissed — the intro replays
   *  once per new raffle (0 = never seen) */
  seasonIntroSeason: number;
  /** Free wheel-of-fortune spins granted by promo codes */
  wheelSpins: number;
}

export interface GameState {
  user: PublicUser;
  inventory: PublicPlate[];
  equipped: PublicPlate[];
  upgrades: string[];
  lastSpinAt: number | null;
  daily: DailyRewardState;
  /** Paid buffs bought but not activated yet */
  items: OwnedItem[];
  /** Currently running buffs (including unburned guarantees) */
  buffs: ActiveBuff[];
  /** Active discounts for shop items / wheel / pass premium */
  discounts: DiscountInfo[];
  /** Claimable pass rewards right now (hero badge) */
  passClaimable: number;
  /** Premium pass purchased for the active pass */
  passPremium: boolean;
  /** An active pass exists (drives shop card + pass section) */
  passActive: boolean;
  /** A pass the player has not opened yet — «new pass» badge on the hero card */
  passBadge: boolean;
  /** Server-initiated message (pass start etc.) to show as a toast */
  questToast: string | null;
  /** Dev build — shop buys are granted without paying */
  devMode: boolean;
  /** Server clock at state build time — clients derive a clock offset
   *  from it so countdowns never skew with the device clock */
  serverNow: number;
  /** Anti-autoclicker captcha gate */
  captcha: CaptchaState;
}

export interface SpinRequest {
  count: number;
}

export interface SpinResult {
  spins: Array<{ plate: GeneratedPlate; plateId: number | null }>;
  balance: number;
  lastSpinAt: number;
}

export interface HistoryItem {
  id: number;
  chars: string;
  region: string;
  rarity: string;
  price: number;
  /** Money spent on this spin */
  spent: number;
  outcome: SpinOutcome | 'sold_later';
  createdAt: number;
}

export interface LeaderboardEntry {
  rank: number;
  userId: number;
  username: string;
  balance: number;
  collectionValue: number;
}
export type PromoKind = 'money' | 'item' | 'pass';

export interface PromoCodeInfo {
  id: number;
  code: string;
  kind: PromoKind;
  /** Shop item id for kind='item' */
  itemId: ShopItemId | null;
  /** Money amount for kind='money', item quantity for kind='item' */
  amount: number;
  maxUses: number;
  uses: number;
  createdAt: number;
}

export interface PromoRedeemResult {
  kind: PromoKind;
  message: string;
  balance?: number;
}

/** Bot-wide statistics for the admin panel */
export interface AdminStats {
  users: number;
  /** Players with API activity in the last 30 seconds */
  online: number;
  newUsers24h: number;
  spins: number;
  spins24h: number;
  plates: number;
  activeListings: number;
  marketSales: number;
  /** Sum of all players' total_sold */
  totalSold: number;
  /** Average length of finished play sessions, seconds (0 = no data yet) */
  avgSessionSeconds: number;
  /** How many finished sessions the average is based on */
  sessionsCount: number;
}

export interface AdminPromoCreateInput {
  kind: PromoKind;
  itemId?: ShopItemId | null;
  /** Money amount or item quantity */
  amount?: number;
  maxUses?: number;
  /** Custom code; random when omitted */
  code?: string;
}

/** Player summary for the admin reset confirmation */
export interface AdminPlayerPreview {
  id: number;
  username: string;
  balance: number;
  totalSold: number;
  spins: number;
  plates: number;
}

export interface AdminResetResult {
  username: string;
  clearedBalance: number;
  removedPlates: number;
  removedSpins: number;
}

export interface AdminBroadcastResult {
  sent: number;
  total: number;
}

export interface BroadcastTemplateInfo {
  id: number;
  text: string;
  attachButton: boolean;
  createdAt: number;
}

export interface BroadcastScheduleInfo {
  text: string;
  timeHm: string;
  enabled: boolean;
}

// ---------- Broadcast media ----------

export type BroadcastMediaKind = 'photo' | 'video';

/** Saved broadcast media (photo / video the owner attached once) */
export interface BroadcastMediaInfo {
  id: number;
  kind: BroadcastMediaKind;
  createdAt: number;
}

// ---------- Season mode ----------

export type SeasonTier = 1 | 2 | 3;

export interface SeasonPrizeInfo {
  tier: SeasonTier;
  giftName: string | null;
  giftDetails: string | null;
}

export interface SeasonInfo {
  id: number;
  name: string;
  status: 'active' | 'finished';
  endsAt: number;
  finishedAt: number | null;
  /** Exactly 3 entries, tiers 1..3, in order */
  prizes: SeasonPrizeInfo[];
  /** Starting balance of every participant */
  startBalance: number;
}

export interface SeasonGameState extends GameState {
  season: SeasonInfo;
}

export interface SeasonPublicInfo {
  season: SeasonInfo | null;
}

export interface SeasonLeaderboardEntry {
  rank: number;
  userId: number;
  username: string;
  balance: number;
  prizeGiftName: string | null;
}

export type SeasonGiftStatus = 'in_warehouse' | 'assigned' | 'sent' | 'failed';

export interface SeasonGiftInfo {
  id: number;
  giftId: string;
  name: string;
  details: string | null;
  status: SeasonGiftStatus;
  tier: SeasonTier | null;
  seasonId: number | null;
  sentToUsername: string | null;
  sentAt: number | null;
  failReason: string | null;
}

export interface SeasonAdminState {
  season: {
    id: number;
    name: string;
    status: 'active' | 'finished';
    durationDays: number;
    startsAt: number;
    endsAt: number;
    finishedAt: number | null;
  } | null;
  participants: number;
  gifts: SeasonGiftInfo[];
  /** season_gifts.id per tier, null = no prize */
  prizes: [number | null, number | null, number | null];
}

export interface SeasonWinnerRow {
  place: number;
  userId: number;
  username: string;
  balance: number;
  giftName: string | null;
  giftSentAt: number | null;
}

export interface SeasonHistoryEntry {
  id: number;
  name: string;
  status: 'active' | 'finished';
  startsAt: number;
  endsAt: number;
  finishedAt: number | null;
  /** Players who entered the season (season_users rows) */
  participants: number;
  top: SeasonWinnerRow[];
}

export interface SeasonSuspiciousAccount {
  flagId: number;
  userId: number;
  username: string | null;
  reason: string;
  spins: number;
  flaggedAt: number;
  /** Latest season spin time of the player */
  lastSpinAt: number | null;
  /** Newest uninterrupted spin run (gap ≤ 15 s), minutes */
  runMinutes: number | null;
  /** Spins inside that run */
  runSpins: number;
  /** Spun within the last 2 minutes */
  live: boolean;
}

/** A unique NFT gift from the admin's own Telegram inventory — the prize pool
 *  for raffles (prizes are handed out manually, no bot deposit) */
export interface OwnerGiftInfo {
  /** Unique name — t.me/nft/<name> link + prize-pool id */
  name: string;
  /** Collection name, e.g. "Plush Pepe" */
  baseName: string;
  model: string;
  backdrop: string;
}

/** Player lookup for the season-account reset (season stats only) */
export interface SeasonAdminPlayerPreview {
  userId: number;
  username: string;
  seasonBalance: number;
  seasonSpins: number;
  seasonPlates: number;
  participates: boolean;
}

// ---------- Support chat ----------

export type SupportSender = 'player' | 'admin';

export interface SupportMessageInfo {
  id: number;
  sender: SupportSender;
  text: string | null;
  hasPhoto: boolean;
  createdAt: number;
}

/** Admin inbox entry: one player conversation */
export interface SupportThreadInfo {
  userId: number;
  username: string | null;
  /** Newest message of the conversation */
  last: SupportMessageInfo;
  /** Player messages the admin has not read yet */
  unread: number;
}

/** Result of a subscription-task check */
export interface SocialTaskCheckResult {
  completed: boolean;
  /** The player is in the chat but the reward is not claimed yet (auto-checks
   *  never pay — the money waits for the manual «Проверить» press) */
  subscribed?: boolean;
  /** Reward credited by THIS check (null when it was already claimed) */
  reward: number | null;
  balance: number;
}

/** Admin flag: a player hanging on the captcha window for 5+ minutes */
export interface CaptchaFlagInfo {
  id: number;
  userId: number;
  username: string | null;
  /** Minutes on the captcha window at flag time */
  minutes: number;
  createdAt: number;
}
