import { getInitData } from './telegram';
import type { GameState, LeaderboardEntry, SpinResult } from '@burnomer/shared';

const TOKEN_KEY = 'burnomer_token';

let token: string | null = sessionStorage.getItem(TOKEN_KEY);

async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
  return data;
}

export async function authenticate(): Promise<void> {
  if (token) {
    // Verify the old token still works
    try {
      await request('/api/state');
      return;
    } catch {
      token = null;
    }
  }
  const initData = getInitData() || 'dev';
  const res = await request<{ token: string }>('/api/auth', 'POST', { initData });
  token = res.token;
  sessionStorage.setItem(TOKEN_KEY, res.token);
}

export const api = {
  state: () => request<GameState>('/api/state'),
  spin: (count: number) => request<SpinResult>('/api/spin', 'POST', { count }),
  sell: (id: number) => request<{ balance: number }>(`/api/plates/${id}/sell`, 'POST'),
  equip: (id: number) => request<{ ok: boolean }>(`/api/plates/${id}/equip`, 'POST'),
  unequip: (id: number) => request<{ ok: boolean }>(`/api/plates/${id}/unequip`, 'POST'),
  collect: () => request<{ collected: number; balance: number }>('/api/collect', 'POST'),
  upgrade: (nodeId: string) =>
    request<{ purchased: string[]; balance: number }>(`/api/upgrades/${nodeId}`, 'POST'),
  leaderboard: () => request<{ entries: LeaderboardEntry[] }>('/api/leaderboard'),
};
