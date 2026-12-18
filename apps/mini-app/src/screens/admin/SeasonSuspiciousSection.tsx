import { useCallback, useEffect, useState } from 'react';
import type { AdminPlayerPreview, CaptchaFlagInfo, SeasonSuspiciousAccount } from '@burnomer/shared';
import { api } from '../../api';
import { useStore } from '../../state';
import { haptic } from '../../telegram';
import { useInnerBack } from '../../navigation';
import { PlayerProfileScreen } from '../PlayerProfileScreen';
import { AdminConfirmModal } from './AdminConfirmModal';
import { errorText } from './ui';

/** Anti-clicker flags of the running raffle: open the profile, reset the
 *  season account (with confirmation) or dismiss the flag */
export function SeasonSuspiciousSection() {
  const { setError } = useStore();
  const [suspicious, setSuspicious] = useState<SeasonSuspiciousAccount[] | null>(null);
  /** Players hanging on the captcha window for 5+ minutes */
  const [captchaFlags, setCaptchaFlags] = useState<CaptchaFlagInfo[] | null>(null);
  const [viewPlayerId, setViewPlayerId] = useState<number | null>(null);
  /** Account waiting for the reset confirmation */
  const [resetCandidate, setResetCandidate] = useState<SeasonSuspiciousAccount | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  /** Forced captcha: target waiting for the confirmation */
  const [forceTarget, setForceTarget] = useState<{ userId: number; name: string } | null>(null);
  const [forceUsername, setForceUsername] = useState('');
  const [forceBusy, setForceBusy] = useState(false);
  const [forceDone, setForceDone] = useState<string | null>(null);

  // Telegram BackButton inside a player profile → back to the list
  useInnerBack(viewPlayerId !== null, () => setViewPlayerId(null));

  const reload = useCallback(async () => {
    try {
      setSuspicious((await api.adminSeasonSuspicious()).accounts);
    } catch (e) {
      setError(errorText(e, 'Ошибка загрузки'));
      setSuspicious([]);
    }
    try {
      setCaptchaFlags((await api.adminCaptchaFlags()).flags);
    } catch {
      setCaptchaFlags(null);
    }
  }, [setError]);

  useEffect(() => {
    void reload();
  }, [reload]);

  /** Run an action, then refresh; resolves to whether it succeeded */
  const act = async (fn: () => Promise<unknown>): Promise<boolean> => {
    try {
      await fn();
      await reload();
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };

  const copyUsername = async (username: string | null, userId: number): Promise<void> => {
    const text = username ? `@${username}` : `Игрок ${userId}`;
    try {
      await navigator.clipboard.writeText(text);
      haptic('light');
      setError(`Скопировано: ${text}`);
    } catch {
      setError(text);
    }
  };

  const findForcePlayer = async () => {
    const username = forceUsername.trim();
    if (!username || forceBusy) return;
    setForceBusy(true);
    try {
      const preview: AdminPlayerPreview = await api.adminFindUser(username);
      haptic('light');
      setForceDone(null);
      setForceTarget({ userId: preview.id, name: `@${preview.username}` });
    } catch (e) {
      setError(errorText(e, 'Игрок не найден'));
    } finally {
      setForceBusy(false);
    }
  };

  const doForce = async () => {
    if (!forceTarget || forceBusy) return;
    setForceBusy(true);
    try {
      await api.adminCaptchaForce(forceTarget.userId);
      haptic('success');
      setError(`Капча выдана: ${forceTarget.name} — на одну крутку`);
      setForceDone(forceTarget.name);
      setForceTarget(null);
      setForceUsername('');
    } catch (e) {
      setError(errorText(e, 'Не удалось выдать капчу'));
    } finally {
      setForceBusy(false);
    }
  };

  if (viewPlayerId !== null) {
    return <PlayerProfileScreen playerId={viewPlayerId} backLabel="К подозрительным" onBack={() => setViewPlayerId(null)} />;
  }

  return (
    <div className="admin-section">
      <div className="screen-title">ПОДОЗРИТЕЛЬНЫЕ</div>
      <div className="screen-sub">Автокликеры и те, кто завис на капче</div>

      {suspicious === null ? (
        <div className="empty-note">Загрузка…</div>
      ) : suspicious.length === 0 ? (
        <div className="empty-note">Подозрений нет</div>
      ) : (
        <div className="card">
          {suspicious.map((a) => (
            <div className="season-gift-row" key={a.flagId}>
              <button className="admin-player-link" onClick={() => setViewPlayerId(a.userId)}>
                {a.username ? `@${a.username}` : `Игрок ${a.userId}`}
              </button>
              <span>{a.reason}</span>
              <span className="gift-meta">
                {a.live ? '🟢 в сети сейчас' : '⚪ не в сети'}
                {a.runMinutes !== null && ` · сессия: ${a.runMinutes} мин`}
                {a.runSpins > 1 && ` · круток подряд: ${a.runSpins}`}
              </span>
              <div className="gift-actions">
                <button className="btn gift-btn" onClick={() => void copyUsername(a.username, a.userId)}>
                  Копировать
                </button>
                <button className="btn gift-btn" onClick={() => setViewPlayerId(a.userId)}>
                  Профиль
                </button>
                <button
                  className="btn gift-btn"
                  onClick={() =>
                    setForceTarget({ userId: a.userId, name: a.username ? `@${a.username}` : `Игрок ${a.userId}` })
                  }
                >
                  Капча
                </button>
                <button className="btn gift-btn" onClick={() => setResetCandidate(a)}>
                  Обнулить в розыгрыше
                </button>
                <button className="btn gift-btn" onClick={() => void act(() => api.adminSeasonDismissFlag(a.flagId))}>
                  Отклонить
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {captchaFlags !== null && captchaFlags.length > 0 && (
        <div className="card">
          <div className="shop-section-title">ЗАВИСЛИ НА КАПЧЕ ({captchaFlags.length})</div>
          <div className="season-hint">В онлайне и сидят на окне проверки дольше 5 минут — бот или бездействие. Обнулять нечего: только отклонить</div>
          {captchaFlags.map((f) => (
            <div className="season-gift-row" key={f.id}>
              <button className="admin-player-link" onClick={() => setViewPlayerId(f.userId)}>
                {f.username ? `@${f.username}` : `Игрок ${f.userId}`}
              </button>
              <span className="gift-meta">
                На капче уже {f.minutes} мин ·{' '}
                {new Date(f.createdAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
              </span>
              <div className="gift-actions">
                <button className="btn gift-btn" onClick={() => void copyUsername(f.username, f.userId)}>
                  Копировать
                </button>
                <button className="btn gift-btn" onClick={() => setViewPlayerId(f.userId)}>
                  Профиль
                </button>
                <button className="btn gift-btn" onClick={() => void act(() => api.adminCaptchaDismissFlag(f.id))}>
                  Отклонить
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="card admin-reset">
        <div className="shop-section-title">ВЫДАТЬ КАПЧУ</div>
        <div className="season-hint">На одну крутку: игрок вводит символы, после этого часовой цикл пойдёт заново</div>
        <div className="detail-row">
          <span>Юзернейм</span>
          <input
            className="price-input price-input-modal"
            type="text"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={32}
            placeholder="@username"
            value={forceUsername}
            onChange={(e) => {
              setForceUsername(e.target.value.replace(/^@/, ''));
              setForceTarget(null);
              setForceDone(null);
            }}
          />
        </div>
        <button
          className={`btn btn-keep ${forceBusy ? 'is-loading' : ''}`}
          disabled={forceBusy || forceUsername.trim().length < 3}
          onClick={() => void findForcePlayer()}
        >
          НАЙТИ ИГРОКА
        </button>
        {forceDone && (
          <div className="admin-reset-preview">
            <span>
              ✅ Капча выдана: <b>{forceDone}</b> — на одну крутку
            </span>
          </div>
        )}
      </div>

      {resetCandidate && (
        <AdminConfirmModal
          title="ОБНУЛИТЬ АККАУНТ В РОЗЫГРЫШЕ?"
          confirmLabel="ДА, ОБНУЛИТЬ"
          busy={resetBusy}
          onConfirm={() => {
            setResetBusy(true);
            void act(() => api.adminSeasonResetUser(resetCandidate.userId)).then((ok) => {
              setResetBusy(false);
              if (!ok) return;
              haptic('success');
              setResetCandidate(null);
            });
          }}
          onCancel={() => setResetCandidate(null)}
          lines={[
            <>
              Игрок: <b>{resetCandidate.username ? `@${resetCandidate.username}` : `Игрок ${resetCandidate.userId}`}</b>
            </>,
            <>Причина: <b>{resetCandidate.reason}</b></>,
            <>
              Круток подряд: <b>{resetCandidate.runSpins}</b>
            </>,
            'Аккаунт в режиме розыгрыша будет обнулён. Основной аккаунт не изменится.',
          ]}
        />
      )}

      {forceTarget && (
        <AdminConfirmModal
          title="ВЫДАТЬ КАПЧУ?"
          confirmLabel="ВЫДАТЬ"
          danger={false}
          busy={forceBusy}
          onConfirm={() => void doForce()}
          onCancel={() => setForceTarget(null)}
          lines={[
            <>
              Игрок: <b>{forceTarget.name}</b>
            </>,
            'Только на одну крутку: следующая генерация потребует ввода символов, после этого часовой цикл пойдёт заново.',
          ]}
        />
      )}
    </div>
  );
}
