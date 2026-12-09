import type { GeneratedPlate } from './plate';
import type { PlayerStats } from './upgrades';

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
}

export interface PublicUser {
  id: number;
  tgId: number;
  username: string | null;
  balance: number;
  pendingIncome: number;
  stats: PlayerStats;
  totalSold: number;
}

export interface GameState {
  user: PublicUser;
  inventory: PublicPlate[];
  equipped: PublicPlate[];
  upgrades: string[];
  lastSpinAt: number | null;
}

export interface SpinRequest {
  count: number;
}

export interface SpinResult {
  spins: Array<{ plate: GeneratedPlate; autoSold: boolean; plateId: number | null }>;
  balance: number;
  lastSpinAt: number;
}

export interface LeaderboardEntry {
  rank: number;
  username: string;
  balance: number;
  collectionValue: number;
}
