import { useEffect, useState } from 'react';
import { MAX_PASS_LEVEL, XP_PER_LEVEL, questProgressLabel, type PassScreenData, type PassTrack } from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { haptic, openInvoice } from '../telegram';
import { PassStrip } from './PassStrip';
import { GiftModal } from './ShopScreen';
import passBannerUrl from '../assets/pass-banner.png';

type QuestTab = 'daily' | 'weekly';

function formatLeft(ms: number): string {
  if (ms <= 0) return 'завершён';
  const h = Math.floor(ms / 3_600_000);
  const d = Math.floor(h / 24);
  return d > 0 ? `${d}д ${h % 24}ч` : `${h}ч`;
}

export function PassScreen() {
  const { refresh, setError, state, tutorialOpen } = useStore();
  const [data, setData] = useState<PassScreenData | null>(null);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [giftOpen, setGiftOpen] = useState(false);
  const [questTab, setQuestTab] = useState<QuestTab>('daily');

  useEffect(() => {
    api.passScreen().then(setData).catch((e) => setError(e instanceof Error ? e.message : 'Ошибка загрузки'));
    // Opening the pass screen clears the «НОВЫЙ ПАСС» badge (shop fetches don't)
    void api.passSeen().catch(() => {});
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // During the tutorial touch scrolling is blocked by the coach — slide the
  // strip so the highlighted tile is inside the visible area
  useEffect(() => {
    if (!tutorialOpen || !data) return;
    document
      .querySelector('[data-tut="pass-free-tile"], [data-tut="pass-locked-tile"]')
      ?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [tutorialOpen, data]);

  const load = () => api.passScreen().then(setData).catch(() => {});

  const claim = async (level: number, track: PassTrack) => {
    if (busy || tutorialOpen) return;
    setBusy(true);
    try {
      await api.passClaim(level, track);
      haptic('success');
      await load();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка сбора');
    } finally {
      setBusy(false);
    }
  };

  const buyPremium = async () => {
    if (busy || data?.premium || tutorialOpen) return;
    setBusy(true);
    try {
      if (state?.devMode) {
        await api.passPremiumDev();
        setError('[DEV] Платный пропуск активирован');
      } else {
        const { url } = await api.passPremiumInvoice();
        const status = await openInvoice(url);
        if (status === 'paid') {
          haptic('success');
          setError('Платный пропуск активирован!');
        } else if (status === 'failed') {
          setError('Оплата не прошла');
        }
      }
      await load();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка покупки');
    } finally {
      setBusy(false);
    }
  };

  const giftPremiumTo = async (rec: { id: number; username: string }) => {
    if (busy || tutorialOpen || !data?.pass) return;
    setBusy(true);
    try {
      if (state?.devMode) {
        await api.passGiftDev(rec.id);
        haptic('success');
        setError(`[DEV] Платный пропуск отправлен @${rec.username}`);
      } else {
        const { url } = await api.passGiftInvoice(rec.id);
        const status = await openInvoice(url);
        if (status === 'paid') {
          haptic('success');
          setError(`🎁 Платный пропуск отправлен @${rec.username}!`);
        } else if (status === 'failed') {
          setError('Оплата не прошла');
        } else {
          setBusy(false);
          return;
        }
      }
      await load();
      await refresh();
      setGiftOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка подарка');
    } finally {
      setBusy(false);
    }
  };

  const questCard = (q: PassScreenData['quests']['daily'][number]) => (
    <div className={`quest-card ${q.completed ? (q.claimed ? 'quest-done' : 'quest-claimable') : ''}`} key={q.id}>
      <span className="quest-body">
        <span className="quest-title">{q.title}</span>
        <span className="quest-progress">{questProgressLabel(q.id, q.progress, q.target)}</span>
        <span className="quest-bar">
          <span className="quest-bar-fill" style={{ width: `${Math.min(100, (q.progress / q.target) * 100)}%` }} />
        </span>
      </span>
      {q.completed && !q.claimed ? (
        <button className="quest-claim-btn" disabled={busy} onClick={() => void claimQuestXp(q.id)}>
          Забрать +{q.xp} XP
        </button>
      ) : (
        <span className="quest-reward">{q.claimed ? '✓' : `+${q.xp} XP`}</span>
      )}
    </div>
  );

  const claimQuestXp = async (id: string) => {
    if (busy || tutorialOpen) return;
    setBusy(true);
    try {
      const { xp } = await api.questClaim(id);
      haptic('success');
      setError(`+${xp} XP получено!`);
      await load();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка забора');
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <div className="loading">Загрузка…</div>;

  const xpInLevel = data.level >= MAX_PASS_LEVEL ? XP_PER_LEVEL : data.xp % XP_PER_LEVEL;

  return (
    <div className="screen pass-screen">
      <div className="pass-bg" style={{ backgroundImage: `url(${passBannerUrl})` }} aria-hidden />
      <div className="pass-header" data-tut="pass-header">
        <div>
          <div className="screen-title">{data.pass ? data.pass.name.toUpperCase() : 'BURPASS'}</div>
          {data.pass && <div className="screen-sub">До конца: {formatLeft(data.pass.endsAt - now)}</div>}
        </div>
        <div className="pass-level-badge">
          <b>{data.level}</b>
          <span>УРОВЕНЬ</span>
          <div className="level-progress">
            <div className="level-progress-fill" style={{ width: `${(xpInLevel / XP_PER_LEVEL) * 100}%` }} />
          </div>
          <span className="pass-xp">{data.level >= MAX_PASS_LEVEL ? 'MAX' : `${xpInLevel}/${XP_PER_LEVEL} XP`}</span>
        </div>
      </div>

      {!data.pass ? (
        <div className="card pass-empty">Следующий пасс скоро! Выполняй задания — опыт пригодится.</div>
      ) : (
        <>
          <PassStrip
            levels={data.levels}
            claimed={new Set(data.claimed)}
            currentLevel={data.level}
            premium={data.premium}
            premiumPrice={data.premiumPrice}
            premiumOriginal={data.premiumOriginal}
            showBuyButton={!data.premium}
            onBuyPremium={() => void buyPremium()}
            onGiftPremium={() => setGiftOpen(true)}
            onClaim={(l, t) => void claim(l, t)}
          />
          {giftOpen && !data.premium && (
            <GiftModal
              title={`ПОДАРИТЬ «${data.pass.name.toUpperCase()}»`}
              price={data.premiumPrice}
              busy={busy}
              onGift={(rec) => void giftPremiumTo(rec)}
              onClose={() => setGiftOpen(false)}
            />
          )}
          <div className="pass-quests">
            <div className="pass-quests-head">
              <div className="mode-switch pp-mode-switch pass-quest-switch">
                <button
                  className={questTab === 'daily' ? 'active' : ''}
                  onClick={() => setQuestTab('daily')}
                >
                  Ежедневные
                </button>
                <button
                  className={questTab === 'weekly' ? 'active' : ''}
                  data-tut="pass-quests-weekly"
                  onClick={() => setQuestTab('weekly')}
                >
                  Еженедельные
                </button>
              </div>
              <span className="pass-quests-reset">
                Обновление заданий
                <br />
                через {formatLeft(questTab === 'daily' ? data.questsResetIn.daily : data.questsResetIn.weekly)}
              </span>
            </div>
            {questTab === 'daily' ? (
              <div className="quest-list" data-tut="pass-quests-daily">
                {data.quests.daily.map(questCard)}
              </div>
            ) : (
              <div className="quest-list">
                {data.quests.weekly.map(questCard)}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
