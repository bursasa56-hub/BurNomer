import { useEffect, useState } from 'react';
import { formatMoney, RARITIES, type PublicPlayerProfile, type Rarity } from '@burnomer/shared';
import { api } from '../api';
import { IconArrowLeft } from '../components/Icons';
import { PlateView } from '../components/Plate';

interface PlayerProfileScreenProps {
  playerId: number;
  onBack(): void;
  /** Back-button caption; defaults to «На рынок» (market entry point) */
  backLabel?: string;
}

export function PlayerProfileScreen({ playerId, onBack, backLabel = 'На рынок' }: PlayerProfileScreenProps) {
  const [profile, setProfile] = useState<PublicPlayerProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'main' | 'season'>('main');

  useEffect(() => {
    let cancelled = false;
    setProfile(null);
    setError(null);
    setView('main');
    api
      .playerProfile(playerId)
      .then((p) => {
        if (!cancelled) setProfile(p);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Ошибка загрузки');
      });
    return () => {
      cancelled = true;
    };
  }, [playerId]);

  const name = profile?.username ?? `Игрок ${playerId}`;
  const initial = (name[0] ?? 'И').toUpperCase();
  const hasSeason = !!profile?.season;
  const season = profile?.season ?? null;

  return (
    <div className="screen profile-screen player-profile">
      <button className="section-back" onClick={onBack}>
        <IconArrowLeft size={16} />
        {backLabel}
      </button>

      {error && <div className="empty-note">{error}</div>}
      {!error && !profile && <div className="empty-note">Загрузка…</div>}

      {profile && (
        <>
          <div className="card profile-hero">
            <div className="avatar avatar-lg">
              {initial}
              <img
                className="avatar-img"
                src={`/api/avatar/${profile.id}`}
                alt=""
                onError={(ev) => {
                  ev.currentTarget.style.display = 'none';
                }}
              />
            </div>
            <div className="profile-hero-meta">
              <span className="profile-name">{name}</span>
              <span className="profile-level">УРОВЕНЬ {profile.level}</span>
            </div>
            <div className="profile-balance">
              <span className="profile-balance-label">
                {view === 'season' ? 'Баланс' : 'Коллекция'}
              </span>
              <b>{formatMoney(view === 'season' ? (season?.balance ?? 0) : profile.collectionValue)}</b>
            </div>
          </div>

          {hasSeason && (
            <div className="mode-switch pp-mode-switch">
              <button className={view === 'main' ? 'active' : ''} onClick={() => setView('main')}>
                Обычный
              </button>
              <button className={view === 'season' ? 'active' : ''} onClick={() => setView('season')}>
                Розыгрыш
              </button>
            </div>
          )}

          {view === 'main' && (
            <>
              <div className="stat-grid">
                <div className="card stat-card">
                  <span className="stat-value">{profile.spins}</span>
                  <span className="stat-label">Генераций</span>
                </div>
                <div className="card stat-card">
                  <span className="stat-value">{profile.plates.length}</span>
                  <span className="stat-label">Номеров в коллекции</span>
                </div>
                <div className="card stat-card">
                  <span className="stat-value">{formatMoney(profile.totalSold)}</span>
                  <span className="stat-label">Всего продано на</span>
                </div>
                <div className="card stat-card">
                  <span className="stat-value">
                    {profile.plates.length > 0 ? formatMoney(profile.collectionValue) : '—'}
                  </span>
                  <span className="stat-label">Стоимость коллекции</span>
                </div>
              </div>

              {profile.plates.length === 0 ? (
                <div className="empty-note">Коллекция пуста</div>
              ) : (
                <div className="pp-section-title">КОЛЛЕКЦИЯ</div>
              )}
              <div className="pp-scroll">
                <div className="inventory-grid">
                  {profile.plates.map((p) => {
                    const meta = RARITIES[p.rarity as Rarity] ?? RARITIES.common;
                    return (
                      <div
                        key={p.id}
                        className="card inventory-card pp-readonly"
                        style={{ '--rarity': meta.color } as React.CSSProperties}
                      >
                        <div className="inventory-card-head">
                          <span className="rarity-dot" style={{ background: meta.color }} />
                          <span className="inventory-rarity">{meta.name}</span>
                          <span className="inventory-price">{formatMoney(p.price)}</span>
                        </div>
                        <PlateView chars={p.chars} region={p.region} rarity={p.rarity as Rarity} quality={p.quality} small />
                        <div className="inventory-card-foot">
                          <span>{new Date(p.createdAt).toLocaleDateString('ru-RU')}</span>
                          <span className={p.equipped ? 'status-slot' : 'status-inv'}>
                            {p.equipped ? 'В слоте' : 'Инвентарь'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {view === 'season' && season && (
            <>
              <div className="stat-grid">
                <div className="card stat-card">
                  <span className="stat-value">{season.spins}</span>
                  <span className="stat-label">Круток</span>
                </div>
                <div className="card stat-card">
                  <span className="stat-value">{season.plates.length}</span>
                  <span className="stat-label">Номеров в коллекции</span>
                </div>
                <div className="card stat-card">
                  <span className="stat-value">{formatMoney(season.balance)}</span>
                  <span className="stat-label">Баланс</span>
                </div>
                <div className="card stat-card">
                  <span className="stat-value">
                    {season.plates.length > 0 ? formatMoney(season.collectionValue) : '—'}
                  </span>
                  <span className="stat-label">Стоимость коллекции</span>
                </div>
              </div>

              {season.plates.length === 0 ? (
                <div className="empty-note">Коллекция пуста</div>
              ) : (
                <div className="pp-section-title">КОЛЛЕКЦИЯ РОЗЫГРЫША</div>
              )}
              <div className="pp-scroll">
                <div className="inventory-grid">
                  {season.plates.map((p) => {
                    const meta = RARITIES[p.rarity as Rarity] ?? RARITIES.common;
                    return (
                      <div
                        key={p.id}
                        className="card inventory-card pp-readonly"
                        style={{ '--rarity': meta.color } as React.CSSProperties}
                      >
                        <div className="inventory-card-head">
                          <span className="rarity-dot" style={{ background: meta.color }} />
                          <span className="inventory-rarity">{meta.name}</span>
                          <span className="inventory-price">{formatMoney(p.price)}</span>
                        </div>
                        <PlateView chars={p.chars} region={p.region} rarity={p.rarity as Rarity} quality={p.quality} small />
                        <div className="inventory-card-foot">
                          <span>{new Date(p.createdAt).toLocaleDateString('ru-RU')}</span>
                          <span className={p.equipped ? 'status-slot' : 'status-inv'}>
                            {p.equipped ? 'В слоте' : 'Инвентарь'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
