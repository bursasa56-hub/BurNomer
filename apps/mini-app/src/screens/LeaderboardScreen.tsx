import { useEffect, useState } from 'react';
import { formatMoney } from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';

interface Entry {
  rank: number;
  userId: number;
  username: string;
  balance: number;
  collectionValue?: number | null;
  prizeGiftName?: string | null;
}

interface LeaderboardScreenProps {
  onOpenPlayer?: (playerId: number) => void;
}

export function LeaderboardScreen({ onOpenPlayer }: LeaderboardScreenProps) {
  const { mode } = useStore();
  const [entries, setEntries] = useState<Entry[]>([]);

  useEffect(() => {
    api
      .leaderboard()
      .then((r) => setEntries(r.entries))
      .catch(() => setEntries([]));
  }, []);

  return (
    <div className="screen">
      <div className="screen-title">{mode === 'season' ? 'ТОП РОЗЫГРЫША' : 'ТОП ИГРОКОВ'}</div>
      {entries.length === 0 && <div className="empty-note">Пока пусто</div>}
      <div className="leaderboard">
        {entries.map((e) => (
          <div
            className={`lb-row ${e.rank <= 3 ? `lb-top lb-${e.rank}` : ''} ${onOpenPlayer ? 'lb-clickable' : ''}`}
            key={e.rank}
            onClick={() => onOpenPlayer?.(e.userId)}
          >
            <span className="lb-rank">{e.rank <= 3 ? ['🥇', '🥈', '🥉'][e.rank - 1] : e.rank}</span>
            {e.userId != null && (
              <img
                className="lb-avatar"
                src={`/api/avatar/${e.userId}`}
                alt=""
                onError={(ev) => {
                  ev.currentTarget.style.display = 'none';
                }}
              />
            )}
            <span className="lb-name">{e.username}</span>
            {e.prizeGiftName && <span className="lb-prize">🎁 {e.prizeGiftName}</span>}
            <span className="lb-value">
              {formatMoney(e.balance)}
              {e.collectionValue != null && <small>коллекция {formatMoney(e.collectionValue)}</small>}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
