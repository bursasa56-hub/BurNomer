import { useCallback, useEffect, useState } from 'react';
import { formatMoney, type AdminStats } from '@burnomer/shared';
import { api } from '../../api';
import { useStore } from '../../state';
import { errorText } from './ui';

export function AdminStatsSection() {
  const { setError } = useStore();
  const [stats, setStats] = useState<AdminStats | null>(null);

  const load = useCallback(async () => {
    try {
      setStats(await api.adminStats());
    } catch (e) {
      setError(errorText(e, 'Ошибка загрузки'));
    }
  }, [setError]);

  useEffect(() => {
    void load();
  }, [load]);

  // the online counter is live — refresh on its own
  useEffect(() => {
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load]);

  return (
    <div className="admin-section">
      <div className="screen-title">СТАТИСТИКА</div>
      <div className="stat-grid">
        <div className="card stat-card stat-online">
          <span className="stat-value">{stats?.online ?? '—'}</span>
          <span className="stat-label">Онлайн сейчас (5 мин)</span>
        </div>
        <div className="card stat-card">
          <span className="stat-value">{stats?.users ?? '—'}</span>
          <span className="stat-label">Игроков всего (+{stats?.newUsers24h ?? 0} за 24ч)</span>
        </div>
        <div className="card stat-card">
          <span className="stat-value">{stats?.spins ?? '—'}</span>
          <span className="stat-label">Круток (+{stats?.spins24h ?? 0} за 24ч)</span>
        </div>
        <div className="card stat-card">
          <span className="stat-value">{stats?.plates ?? '—'}</span>
          <span className="stat-label">Номеров у игроков</span>
        </div>
        <div className="card stat-card">
          <span className="stat-value">{stats?.activeListings ?? '—'}</span>
          <span className="stat-label">Активных лотов</span>
        </div>
        <div className="card stat-card">
          <span className="stat-value">{stats?.marketSales ?? '—'}</span>
          <span className="stat-label">Продаж на рынке</span>
        </div>
        <div className="card stat-card">
          <span className="stat-value">{stats ? formatMoney(stats.totalSold) : '—'}</span>
          <span className="stat-label">Всего продано на</span>
        </div>
        <div className="card stat-card">
          <span className="stat-value">{stats && stats.sessionsCount > 0 ? formatDuration(stats.avgSessionSeconds) : '—'}</span>
          <span className="stat-label">Средняя сессия · в игре до выхода ({stats?.sessionsCount ?? 0} замеров)</span>
        </div>
      </div>
      <button className="btn btn-keep admin-refresh-btn" onClick={() => void load()}>
        ОБНОВИТЬ
      </button>
    </div>
  );
}

function formatDuration(seconds: number): string {
  const min = Math.max(1, Math.round(seconds / 60));
  if (min < 60) return `${min} мин`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m > 0 ? `${h} ч ${m} мин` : `${h} ч`;
}
