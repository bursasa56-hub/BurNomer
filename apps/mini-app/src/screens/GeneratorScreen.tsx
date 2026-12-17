import { useCallback, useEffect, useRef, useState } from 'react';
import {
  RARITIES,
  SPIN_COST,
  activeBuffs,
  detectModifiers,
  describeModifiers,
  formatMoney,
  freeSpinWaitMs,
  guaranteeRarityOf,
  moneyMultiplier,
  type GeneratedPlate,
  type Rarity,
} from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { isSoundEnabled, playSound, preloadReelSound, playReelSound, stopReelSound, toggleSound } from '../sounds';
import { PlateCard } from '../components/PlateCard';
import { CaptchaModal } from '../components/CaptchaModal';
import { Confetti, Flash } from '../components/Confetti';
import { IconSlot, IconLock, IconGift, IconArrowRight, IconSoundOn, IconSoundOff } from '../components/Icons';
import { haptic } from '../telegram';
import { BuffChip } from './ShopScreen';

interface ResultCard {
  key: number;
  plate: GeneratedPlate;
  plateId: number | null;
  sold: boolean;
}

export function GeneratorScreen({
  onOpenRewards,
  onOpenInventory,
}: {
  onOpenRewards(): void;
  onOpenInventory(): void;
}) {
  const { state, stateAt, clockOffset, setError, refresh, soldPlateIds, markPlatesSold, addPendingPlates, clearPendingPlates, mode } = useStore();
  const [results, setResults] = useState<ResultCard[]>([]);
  const [spinning, setSpinning] = useState(false);
  const [selling, setSelling] = useState<number | null>(null);
  const [sellingAll, setSellingAll] = useState(false);
  const [multi, setMulti] = useState(1);
  const [now, setNow] = useState(Date.now());
  const [burst, setBurst] = useState(0);
  const [flash, setFlash] = useState<{ n: number; kind: 'epic' | 'mythic' | 'legendary' | 'secret' } | null>(null);
  const [localCooldownEnd, setLocalCooldownEnd] = useState<number | null>(null);
  const [soundOn, setSoundOn] = useState(isSoundEnabled);
  /** Spin size waiting behind the captcha window (null = no captcha on screen) */
  const [captchaFor, setCaptchaFor] = useState<number | null>(null);
  /** Reel duration frozen at spin start — a buff expiring mid-spin must not
   *  restart / shorten the running reel animation */
  const [spinReelMs, setSpinReelMs] = useState<number | null>(null);
  const keyRef = useRef(0);
  const spinInFlight = useRef(false);
  /** True only after a successful spin whose reels are still spinning —
   *  celebration effects fire exclusively on the fresh reveal */
  const revealPendingRef = useRef(false);

  const user = state?.user;
  const stats = user?.stats;

  // Paid buffs currently running (timed + unburned guarantees)
  // Server timestamps (buff expiry) are compared against the server clock:
  // the local clock may be minutes off
  const serverNow = Date.now() + clockOffset;
  const runningBuffs = state ? activeBuffs(state.buffs, serverNow) : [];
  const guarantee = runningBuffs.find((b) => b.category === 'guarantee');
  const moneyMult = state ? moneyMultiplier(state.buffs, now) : 1;

  useEffect(() => {
    if (multi > (stats?.maxSpins ?? 1)) setMulti(1);
  }, [stats?.maxSpins, multi]);

  // A guarantee only works on a single spin — force ×1 and lock the rest
  useEffect(() => {
    if (guarantee && multi !== 1) setMulti(1);
  }, [guarantee, multi]);

  // Inventory capacity: every new plate needs a free place (state.inventory
  // already excludes equipped and market-listed plates — same rule as the server)
  const inventoryCount = state?.inventory.length ?? 0;
  const inventoryCap = stats?.inventoryCap ?? 0;
  const freePlaces = inventoryCap - inventoryCount;
  const inventoryFull = freePlaces <= 0;

  // Not enough place for the chosen multi → step down
  useEffect(() => {
    if (freePlaces >= 1 && multi > freePlaces) setMulti(freePlaces);
  }, [freePlaces, multi]);

  // Cooldown ticker
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);

  // Warm the reel sound matching the current cooldown (lazy download once)
  const cooldownMs = stats?.cooldownMs;
  useEffect(() => {
    if (cooldownMs) void preloadReelSound(cooldownMs);
  }, [cooldownMs]);

  // Cooldown counts down against the clock it came from: a locally initiated
  // spin uses the device clock, a fresh page load (server timestamp) uses the
  // server clock — otherwise a skewed device clock stretches the wait
  const cooldownEnd = localCooldownEnd ?? (state?.lastSpinAt ?? 0) + (stats?.cooldownMs ?? 0);
  const cooldownRemaining =
    localCooldownEnd !== null
      ? Math.max(0, localCooldownEnd - now)
      : Math.max(0, cooldownEnd - serverNow);
  const freeSpin = !!guarantee && multi === 1;
  // Broke-safety-net: balance can't cover a single spin → free spin each 10 min
  const broke = (user?.balance ?? 0) < SPIN_COST;
  const brokeWaitMs = broke ? freeSpinWaitMs(user?.lastFreeSpinAt ?? null, serverNow) : 0;
  const brokeFree = broke && brokeWaitMs === 0 && multi === 1;
  const canSpin =
    !!stats &&
    !spinning &&
    cooldownRemaining === 0 &&
    !inventoryFull &&
    (!guarantee || multi === 1) &&
    (freeSpin || brokeFree || (user?.balance ?? 0) >= SPIN_COST * multi);

  // A broke player can only use the single free spin
  useEffect(() => {
    if (broke && multi !== 1) setMulti(1);
  }, [broke, multi]);

  const doSpin = useCallback(
    async (count: number, skipCaptcha = false) => {
      if (spinInFlight.current || !stats) return;
      // Anti-autoclicker gate: the blocking captcha window opens on top
      if (!skipCaptcha && state?.captcha?.required) {
        setCaptchaFor(count);
        return;
      }
      spinInFlight.current = true;
      setSpinning(true);
      playSound('spinStart', 0.7);
      const reelMs = stats.cooldownMs ?? 10000;
      setSpinReelMs(reelMs);
      try {
        const result = await api.spin(count);
        haptic('medium');
        keyRef.current += 1;
        const cards = result.spins.map((s, i) => ({
          key: keyRef.current * 10 + i,
          plate: s.plate,
          plateId: s.plateId,
          sold: false,
        }));
        setResults(cards);
        // reel ticks start together with the cards so sound and animation
        // are perfectly in sync. The reel ALWAYS plays: with the sound off it
        // runs muted, and a mid-spin toggle just unmutes it — no restart
        playReelSound(reelMs);
        // hide the fresh plates in the inventory until the reels finish
        addPendingPlates(cards.map((c) => c.plateId!).filter((id) => Number.isFinite(id)));
        revealPendingRef.current = true;
        // Local cooldown (immune to server clock skew): next spin is allowed
        // exactly when the reel animation ends
        setLocalCooldownEnd(Date.now() + reelMs);
        // Update balance + lastSpinAt locally, then re-sync in background
        await refresh();
      } catch (e) {
        revealPendingRef.current = false;
        setSpinReelMs(null);
        stopReelSound();
        playSound('error', 0.5);
        // the hour ran out between the press and the request → captcha now
        if ((e as { captchaRequired?: boolean }).captchaRequired) {
          setSpinning(false);
          spinInFlight.current = false;
          setCaptchaFor(count);
          return;
        }
        setError(e instanceof Error ? e.message : 'Ошибка прокрутки');
        setSpinning(false);
        spinInFlight.current = false;
      }
    },
    [stats, setError, refresh, state?.captcha?.required],
  );

  // Confetti + flash fire when the reels finish and the loot is revealed.
  // Guarded by revealPendingRef so error paths (spinning off with stale
  // results) never trigger a premature celebration.
  useEffect(() => {
    if (spinning || results.length === 0) return;
    if (!revealPendingRef.current) return;
    revealPendingRef.current = false;
    const best = results.reduce(
      (a, b) => (RARITIES[b.plate.rarity].basePrice > RARITIES[a.plate.rarity].basePrice ? b : a),
      results[0]!,
    );
    setBurst((n) => n + 1);
    if (
      best.plate.rarity === 'legendary' ||
      best.plate.rarity === 'epic' ||
      best.plate.rarity === 'mythic' ||
      best.plate.rarity === 'secret'
    ) {
      // epic gets the mid fanfare, mythic+ the full legendary one
      playSound(best.plate.rarity === 'epic' ? 'rare' : 'legendary', 0.9);
      setFlash({
        n: keyRef.current,
        kind:
          best.plate.rarity === 'epic'
            ? 'epic'
            : best.plate.rarity === 'mythic'
              ? 'mythic'
              : best.plate.rarity === 'secret'
                ? 'secret'
                : 'legendary',
      });
      haptic('success');
    } else {
      playSound('reveal', 0.7);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spinning]);

  const onReelDone = useCallback(() => {
    stopReelSound();
    setSpinning(false);
    setSpinReelMs(null);
    spinInFlight.current = false;
    // the animation is over — new plates may now appear in the inventory
    clearPendingPlates();
  }, [clearPendingPlates]);

  // Safety: if reels never report completion (tab switch etc.), reset state.
  // The reel can legitimately take the whole cooldown, so add headroom.
  useEffect(() => {
    if (!spinning) return;
    const t = setTimeout(() => {
      stopReelSound();
      setSpinning(false);
      setSpinReelMs(null);
      spinInFlight.current = false;
      clearPendingPlates();
    }, (spinReelMs ?? stats?.cooldownMs ?? 10000) + 6000);
    return () => clearTimeout(t);
  }, [spinning, spinReelMs, stats?.cooldownMs]);

  // An interrupted spin (the app was closed mid-reel) RESUMES on return:
  // while the server cooldown of the last spin is still running, the plates
  // it already produced spin again and land exactly when the cooldown ends
  useEffect(() => {
    if (!state || !stats || spinning || results.length > 0) return;
    const last = state.lastSpinAt;
    if (!last) return;
    const remainingMs = last + stats.cooldownMs - (Date.now() + clockOffset);
    if (remainingMs <= 0) return;
    // plates of that spin: inserted in one transaction, createdAt = lastSpinAt
    const spun = state.inventory.filter((p) => Math.abs(p.createdAt - last) <= 1000).reverse();
    if (spun.length === 0) return;
    spinInFlight.current = true;
    keyRef.current += 1;
    setResults(
      spun.map((p, i) => ({
        key: keyRef.current * 10 + i,
        plate: {
          chars: p.chars,
          region: p.region,
          rarity: p.rarity as GeneratedPlate['rarity'],
          quality: p.quality,
          price: p.price,
          modifiers: detectModifiers(p.chars, p.quality),
          modifiersDetail: describeModifiers(detectModifiers(p.chars, p.quality), p.quality),
        },
        plateId: p.id,
        sold: false,
      })),
    );
    // hide them in the inventory grid until the resumed reels finish
    addPendingPlates(spun.map((p) => p.id));
    revealPendingRef.current = true;
    setSpinReelMs(remainingMs);
    setLocalCooldownEnd(Date.now() + remainingMs);
    setSpinning(true);
    playReelSound(remainingMs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, stats, spinning, results.length, clockOffset]);


  const sell = async (card: ResultCard) => {
    if (card.plateId === null) return;
    setSelling(card.plateId);
    try {
      await api.sell(card.plateId);
      haptic('success');
      playSound('sell', 0.85);
      markPlatesSold([card.plateId]);
      setResults((rs) => rs.map((r) => (r.key === card.key ? { ...r, sold: true } : r)));
      await refresh();
    } catch (e) {
      playSound('error', 0.5);
      setError(e instanceof Error ? e.message : 'Ошибка продажи');
    } finally {
      setSelling(null);
    }
  };

  const bestRarity = results.reduce<Rarity | null>((best, r) => {
    const cur = r.plate.rarity as Rarity;
    if (!best) return cur;
    return RARITIES[cur].basePrice > RARITIES[best].basePrice ? cur : best;
  }, null);

  const sellableIds = results.filter((r) => !r.sold && r.plateId !== null).map((r) => r.plateId!);
  const sellAllTotal = results.filter((r) => !r.sold).reduce((s, r) => s + r.plate.price, 0) * moneyMult;

  const sellAll = async () => {
    if (sellableIds.length === 0) return;
    setSellingAll(true);
    try {
      const res = await api.sellBulk(sellableIds);
      haptic('success');
      playSound('sell', 0.85);
      markPlatesSold(sellableIds);
      setResults((rs) => rs.map((r) => ({ ...r, sold: true })));
      setError(`Продано ${res.sold} шт. на ${formatMoney(res.total)}`);
      await refresh();
    } catch (e) {
      playSound('error', 0.5);
      setError(e instanceof Error ? e.message : 'Ошибка продажи');
    } finally {
      setSellingAll(false);
    }
  };
  const burstIntensity =
    bestRarity === 'secret'
      ? 'ultra'
      : bestRarity === 'legendary' || bestRarity === 'epic' || bestRarity === 'mythic'
        ? 'mega'
        : 'normal';

  return (
    <div className="screen generator-screen">
      <Confetti burst={burst} intensity={burstIntensity} />
      {flash && <Flash trigger={flash.n} kind={flash.kind} />}

      {mode !== 'season' && state?.daily && !state.daily.claimedToday && state.daily.reward !== null && (
        <button className="daily-banner" onClick={onOpenRewards}>
          <span className="menu-icon menu-icon-gold">
            <IconGift size={18} />
          </span>
          <span className="daily-banner-text">
            <b>ДНЕВНАЯ НАГРАДА</b>
            <span>
              +{formatMoney(state.daily.reward)} — забрать самому
            </span>
          </span>
          <IconArrowRight size={16} className="menu-arrow" />
        </button>
      )}

      {runningBuffs.length > 0 && (
        <div className="buff-chips">
          {runningBuffs.map((b) => (
            <BuffChip key={b.category} itemId={b.itemId} expiresAt={b.expiresAt} now={now} />
          ))}
        </div>
      )}

      <div className="generator-stage">
        <div className="stage-head">
          <span className="stage-title">ГЕНЕРАТОР НОМЕРОВ</span>
          <button
            className={`sound-toggle ${soundOn ? '' : 'off'}`}
            title={soundOn ? 'Выключить звук' : 'Включить звук'}
            aria-label={soundOn ? 'Выключить звук' : 'Включить звук'}
            onClick={() => {
              const enabled = toggleSound();
              setSoundOn(enabled);
              haptic('light');
              if (enabled) playSound('click', 0.6);
            }}
          >
            {soundOn ? <IconSoundOn size={18} /> : <IconSoundOff size={18} />}
          </button>
        </div>

        {results.length > 0 ? (
          <div className={`results-grid results-${results.length}`}>
          {results.map((card, i) => (
            <PlateCard
              key={card.key}
              plate={card.plate}
              sellPrice={moneyMult > 1 ? Math.round(card.plate.price * moneyMult) : undefined}
              reel={spinning ? { chars: card.plate.chars, region: card.plate.region } : null}
              revealed={!spinning}
              // each card's reel is scaled so the LAST symbol lands exactly at
              // the end of the cooldown (plate.tsx lands region at 92%)
              reelDuration={((spinReelMs ?? stats?.cooldownMs ?? 10000) - i * 150) / 0.92}
              reelDelay={i * 150}
              onReelDone={i === results.length - 1 ? onReelDone : undefined}
              onSell={card.sold ? undefined : () => void sell(card)}
              selling={selling === card.plateId}
              sold={card.sold || (card.plateId !== null && soldPlateIds.has(card.plateId))}
            />
          ))}
          </div>
        ) : (
          <div className="generator-empty">
            <div className="generator-empty-icon">
              <IconSlot size={26} />
            </div>
            <div className="generator-empty-title">КРУТИ И ЗАРАБАТЫВАЙ</div>
            <p>Чем реже номер — тем дороже он стоит.</p>
            <p>Нажми «КРУТИТЬ», чтобы начать.</p>
          </div>
        )}
      </div>

      <div className="generator-controls">
        <div className="multi-row">
          {Array.from({ length: stats?.maxSpins ?? 1 }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              className={`multi-btn ${multi === n ? 'active' : ''}`}
              onClick={() => setMulti(n)}
              disabled={spinning || (!!guarantee && n !== 1) || freePlaces < n}
              title={freePlaces < n ? 'В инвентаре мало места' : undefined}
            >
              <span>×{n}</span>
              <small>{guarantee && n !== 1 ? 'гарант' : formatMoney(SPIN_COST * n)}</small>
            </button>
          ))}
          {Array.from({ length: 4 - (stats?.maxSpins ?? 1) }, (_, i) => (
            <button key={`lock${i}`} className="multi-btn locked" disabled>
              <span>×{stats!.maxSpins + i + 1}</span>
              <IconLock size={13} />
            </button>
          ))}
        </div>
        <div className="spin-row">
          <button
            className={`btn btn-primary btn-spin ${spinning ? 'is-loading' : ''} ${freeSpin || brokeFree ? 'btn-spin-free' : ''}`}
            disabled={!canSpin}
            onClick={() => void doSpin(multi)}
          >
            {spinning
              ? 'КРУТИМ…'
              : cooldownRemaining > 0
                ? `ОЖИДАНИЕ ${(cooldownRemaining / 1000).toFixed(1)} С`
                : inventoryFull
                  ? 'ИНВЕНТАРЬ ПОЛОН'
                  : freeSpin
                    ? `КРУТИТЬ · БЕСПЛАТНО · ${
                        guaranteeRarityOf(guarantee!.itemId) === 'epic'
                          ? 'ЭПИК'
                          : guaranteeRarityOf(guarantee!.itemId) === 'mythic'
                            ? 'МИФИК'
                            : 'ЛЕГЕНДА'
                      }`
                    : broke && brokeWaitMs > 0
                      ? `БЕСПЛАТНАЯ КРУТКА ЧЕРЕЗ ${Math.floor(brokeWaitMs / 60_000)}:${String(Math.floor((brokeWaitMs % 60_000) / 1000)).padStart(2, '0')}`
                      : brokeFree
                        ? 'БЕСПЛАТНАЯ КРУТКА'
                        : `КРУТИТЬ${multi > 1 ? ` ×${multi}` : ''} · ${formatMoney(SPIN_COST * multi)}`}
          </button>
        </div>
        {inventoryFull && (
          <div className="capacity-warning">
            <span>
              📦 Инвентарь заполнен ({inventoryCount}/{inventoryCap}) — продайте номера или прокачайте вместимость
            </span>
            <button className="btn btn-keep btn-mini" onClick={onOpenInventory}>
              К ИНВЕНТАРЮ
            </button>
          </div>
        )}
        {results.length > 1 && !spinning && sellableIds.length > 0 && (
          <button
            className={`btn btn-keep btn-sell-all ${sellingAll ? 'is-loading' : ''}`}
            disabled={sellingAll}
            onClick={() => void sellAll()}
          >
            ПРОДАТЬ ВСЕ ({sellableIds.length}) · {formatMoney(sellAllTotal)}
            {moneyMult > 1 && <span className="mult-badge">×2</span>}
          </button>
        )}
      </div>

      <div className="generator-tips">
        <span className="generator-tips-title">КАК ПРОКАЧИВАТЬСЯ</span>
        <span className="generator-tips-item">Где: Профиль → «Прокачка»</span>
        <span className="generator-tips-item">Скорость — крутка быстрее, вплоть до 2,5 с</span>
        <span className="generator-tips-item">Удача — выше качество и цена выбитых номеров</span>
        <span className="generator-tips-item">Мультипрокрутка — до 4 номеров за одну крутку</span>
        <span className="generator-tips-item">Слоты — больше номеров приносят пассивный доход</span>
        <span className="generator-tips-item">Инвентарь — больше места для номеров (с 5 до 100)</span>
      </div>

      <CaptchaModal
        open={captchaFor !== null}
        onSolved={() => {
          const count = captchaFor ?? 1;
          setCaptchaFor(null);
          void doSpin(count, true);
        }}
      />
    </div>
  );
}
