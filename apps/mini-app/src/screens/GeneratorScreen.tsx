import { useCallback, useEffect, useRef, useState } from 'react';
import { RARITIES, SPIN_COST, formatMoney, type GeneratedPlate, type Rarity } from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { PlateCard } from '../components/PlateCard';
import { Confetti, Flash } from '../components/Confetti';
import { haptic } from '../telegram';

interface ResultCard {
  key: number;
  plate: GeneratedPlate;
  autoSold: boolean;
  plateId: number | null;
  sold: boolean;
}

export function GeneratorScreen() {
  const { state, setError, refresh } = useStore();
  const [results, setResults] = useState<ResultCard[]>([]);
  const [spinning, setSpinning] = useState(false);
  const [selling, setSelling] = useState<number | null>(null);
  const [multi, setMulti] = useState(1);
  const [now, setNow] = useState(Date.now());
  const [burst, setBurst] = useState(0);
  const [flash, setFlash] = useState<{ n: number; kind: 'epic' | 'legendary' } | null>(null);
  const [autoSpinOn, setAutoSpinOn] = useState(false);
  const keyRef = useRef(0);
  const spinInFlight = useRef(false);

  const user = state?.user;
  const stats = user?.stats;

  useEffect(() => {
    if (multi > (stats?.maxSpins ?? 1)) setMulti(1);
  }, [stats?.maxSpins, multi]);

  // Cooldown ticker
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);

  const cooldownEnd = (state?.lastSpinAt ?? 0) + (stats?.cooldownMs ?? 0);
  const cooldownRemaining = Math.max(0, cooldownEnd - now);
  const cooldownProgress =
    stats?.cooldownMs ? Math.min(1, Math.max(0, 1 - cooldownRemaining / stats.cooldownMs)) : 1;
  const canSpin = !!stats && !spinning && cooldownRemaining === 0 && (user?.balance ?? 0) >= SPIN_COST * multi;

  const doSpin = useCallback(
    async (count: number) => {
      if (spinInFlight.current || !stats) return;
      spinInFlight.current = true;
      setSpinning(true);
      try {
        const result = await api.spin(count);
        haptic('medium');
        keyRef.current += 1;
        const cards = result.spins.map((s, i) => ({
          key: keyRef.current * 10 + i,
          plate: s.plate,
          autoSold: s.autoSold,
          plateId: s.plateId,
          sold: false,
        }));
        setResults(cards);
        setBurst((n) => n + 1);
        const best = cards.reduce(
          (a, b) => (RARITIES[b.plate.rarity].basePrice > RARITIES[a.plate.rarity].basePrice ? b : a),
          cards[0]!,
        );
        const bestRarity = best.plate.rarity;
        if (bestRarity === 'legendary' || bestRarity === 'epic') {
          setFlash({ n: keyRef.current, kind: bestRarity === 'legendary' ? 'legendary' : 'epic' });
          haptic('success');
        }
        // Update balance + lastSpinAt locally, then re-sync in background
        await refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Ошибка прокрутки');
        setSpinning(false);
        spinInFlight.current = false;
      }
    },
    [stats, setError, refresh],
  );

  const onReelDone = useCallback(() => {
    setSpinning(false);
    spinInFlight.current = false;
  }, []);

  // Safety: if reels never report completion (tab switch etc.), reset state
  useEffect(() => {
    if (!spinning) return;
    const t = setTimeout(() => {
      setSpinning(false);
      spinInFlight.current = false;
    }, 8000);
    return () => clearTimeout(t);
  }, [spinning]);

  // Auto-spin loop: schedule from cooldown end, independent of the `now` ticker
  useEffect(() => {
    if (!autoSpinOn || !stats?.autoSpin || spinning) return;
    const wait = Math.max(0, cooldownEnd - Date.now()) + 250;
    const t = setTimeout(() => {
      if ((user?.balance ?? 0) >= SPIN_COST) void doSpin(1);
    }, wait);
    return () => clearTimeout(t);
  }, [autoSpinOn, stats?.autoSpin, spinning, cooldownEnd, user?.balance, doSpin]);

  const sell = async (card: ResultCard) => {
    if (card.plateId === null) return;
    setSelling(card.plateId);
    try {
      await api.sell(card.plateId);
      haptic('success');
      setResults((rs) => rs.map((r) => (r.key === card.key ? { ...r, sold: true } : r)));
      await refresh();
    } catch (e) {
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
  const megaBurst = bestRarity === 'legendary' || bestRarity === 'epic' ? 'mega' : 'normal';

  return (
    <div className="screen generator-screen">
      <Confetti burst={burst} intensity={megaBurst} />
      {flash && <Flash trigger={flash.n} kind={flash.kind} />}

      <div className="generator-header">
        <div className="region-pill">🌐 Любой регион</div>
      </div>

      {results.length > 0 && (
        <div className={`results-grid results-${results.length}`}>
          {results.map((card, i) => (
            <PlateCard
              key={card.key}
              plate={card.plate}
              reel={spinning ? { chars: card.plate.chars, region: card.plate.region } : null}
              reelDelay={i * 150}
              onReelDone={i === results.length - 1 ? onReelDone : undefined}
              onSell={card.sold ? undefined : () => void sell(card)}
              selling={selling === card.plateId}
              autoSold={card.autoSold || card.sold}
            />
          ))}
        </div>
      )}

      {results.length === 0 && (
        <div className="generator-empty">
          <div className="generator-empty-title">🎰 ГЕНЕРАТОР НОМЕРОВ</div>
          <p>Крути номерные знаки. Чем реже номер — тем дороже.</p>
          <p>Нажми «Крутить», чтобы начать.</p>
        </div>
      )}

      <div className="generator-controls">
        <div className="spin-multi">
          {Array.from({ length: stats?.maxSpins ?? 1 }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              className={`multi-btn ${multi === n ? 'active' : ''}`}
              onClick={() => setMulti(n)}
              disabled={spinning}
            >
              ×{n}
            </button>
          ))}
          {Array.from({ length: 4 - (stats?.maxSpins ?? 1) }, (_, i) => (
            <button key={`lock${i}`} className="multi-btn locked" disabled>
              ×{stats!.maxSpins + i + 1} 🔒
            </button>
          ))}
        </div>
        <div className="spin-row">
          <button
            className="btn btn-spin"
            disabled={!canSpin}
            onClick={() => void doSpin(multi)}
          >
            {spinning
              ? 'КРУТИМ…'
              : cooldownRemaining > 0
                ? `ЖДИ ${(cooldownRemaining / 1000).toFixed(1)} с`
                : `КРУТИТЬ ${multi > 1 ? `×${multi}` : ''} · ${formatMoney(SPIN_COST * multi)}`}
          </button>
          {stats?.autoSpin && (
            <button
              className={`btn btn-autospin ${autoSpinOn ? 'active' : ''}`}
              onClick={() => setAutoSpinOn((v) => !v)}
              title="Автопрокрутка"
            >
              {autoSpinOn ? '🔄 ВКЛ' : '🔄 ВЫКЛ'}
            </button>
          )}
        </div>
        <div className="cooldown-bar">
          <div className="cooldown-fill" style={{ width: `${cooldownProgress * 100}%` }} />
        </div>
      </div>
    </div>
  );
}
