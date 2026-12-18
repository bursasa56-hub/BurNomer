import { useEffect, useMemo, useRef, useState } from 'react';
import {
  SHOP_ITEMS,
  WHEEL_ITEMS,
  WHEEL_PRICE_STARS,
  WHEEL_SEASON_PRICE_STARS,
  activeBuffs,
  seasonPriceStars,
  type ShopItem,
  type ShopItemId,
} from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { haptic, openInvoice } from '../telegram';
import { playSound } from '../sounds';
import { IconStar, IconPotion, IconSpeed, IconCoins, IconTargetArrow } from '../components/Icons';

function formatRemaining(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function itemBigIcon(item: ShopItem, size = 22) {
  if (item.category === 'luck') return <IconPotion size={size} />;
  if (item.category === 'speed') return <IconSpeed size={size} />;
  if (item.category === 'money') return <IconCoins size={size} />;
  return <IconTargetArrow size={size} />;
}

/** Catalog grouped into visual sections */
const SHOP_SECTIONS: Array<{ title: string; ids: ShopItemId[] }> = [
  { title: '🍀 ЗЕЛЬЯ УДАЧИ', ids: ['luck_x2', 'luck_x5', 'luck_x10'] },
  { title: '⚡ СКОРОСТЬ', ids: ['speed_5', 'speed_10', 'speed_15'] },
  { title: '💰 ДЕНЬГИ ×2', ids: ['money_5', 'money_10', 'money_15'] },
  { title: '🎯 ГАРАНТИЯ РЕДКОСТИ', ids: ['guarantee_epic', 'guarantee_mythic'] },
];

export function BuffChip({ itemId, expiresAt, now }: { itemId: ShopItemId; expiresAt: number | null; now: number }) {
  const item = SHOP_ITEMS[itemId];
  const guaranteeLabel = item.id === 'guarantee_epic' ? 'ЭПИК' : item.id === 'guarantee_mythic' ? 'МИФИК' : 'ЛЕГЕНДА';
  const guaranteeClass = item.id === 'guarantee_epic' ? '' : item.id === 'guarantee_mythic' ? 'buff-chip-mythic' : 'buff-chip-legendary';
  return (
    <div className={`buff-chip buff-chip-${item.category} ${item.category === 'guarantee' ? guaranteeClass : ''}`}>
      <span className="buff-chip-icon">{itemBigIcon(item, 14)}</span>
      <span className="buff-chip-label">
        {item.category === 'guarantee' ? (
          <>ГАРАНТ · {guaranteeLabel}</>
        ) : (
          <>
            {item.category === 'luck' ? `УДАЧА ×${item.value}` : item.category === 'speed' ? 'БЫСТРО' : `ДЕНЬГИ ×${item.value}`}
            {' · '}
            {expiresAt !== null && <b>{formatRemaining(expiresAt - now)}</b>}
          </>
        )}
      </span>
    </div>
  );
}

/* ---------- Колесо фортуны ---------- */

const WHEEL_COLORS = ['#2f7d4f', '#1b3a5c', '#7d5a2f', '#5c1b4a', '#2f5c1b', '#5c2f1b', '#1b5c7d', '#5c7d1b', '#4a1b5c', '#7d2f1b', '#1b7d5c'];
const WHEEL_SEG = 360 / WHEEL_ITEMS.length;

/** Колесо фортуны — первый блок магазина. Прокрутка за звёзды: выпадает
 *  случайный бафф из магазина (дорогие — редко). Приз выбирает сервер ДО
 *  оплаты, после оплаты колесо докручивается до настоящего результата */
function WheelCard() {
  const { refresh, mode, setError } = useStore();
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [prize, setPrize] = useState<ShopItemId | null>(null);
  const busyRef = useRef(false);

  const price = mode === 'season' ? WHEEL_SEASON_PRICE_STARS : WHEEL_PRICE_STARS;
  const gradient = WHEEL_ITEMS.map(
    (w, i) => `${WHEEL_COLORS[i % WHEEL_COLORS.length]} ${i * WHEEL_SEG}deg ${(i + 1) * WHEEL_SEG}deg`,
  ).join(', ');

  const spin = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setSpinning(true);
    setPrize(null);
    try {
      const res = await api.wheelSpin();
      if (res.url) {
        const status = await openInvoice(res.url);
        if (status !== 'paid') {
          setSpinning(false);
          busyRef.current = false;
          return;
        }
      }
      // оплата прошла (или dev-режим) — докручиваем колесо до приза
      const idx = WHEEL_ITEMS.findIndex((w) => w.itemId === res.itemId);
      const center = (idx + 0.5) * WHEEL_SEG;
      haptic('medium');
      playSound('spinStart', 0.6);
      setRotation((r) => {
        const current = ((r % 360) + 360) % 360;
        const target = (360 - center) % 360;
        return r + 360 * 5 + ((target - current + 360) % 360);
      });
      setTimeout(() => {
        playSound('reveal', 0.85);
        haptic('success');
        setPrize(res.itemId);
        setSpinning(false);
        busyRef.current = false;
        void refresh();
      }, 4400);
    } catch (e) {
      setSpinning(false);
      busyRef.current = false;
      setError(e instanceof Error ? e.message : 'Ошибка прокрутки');
    }
  };

  const prizeName = prize ? SHOP_ITEMS[prize].name : null;

  return (
    <div className="card wheel-card">
      <div className="shop-section-title">🎰 КОЛЕСО ФОРТУНЫ</div>
      <div className="wheel-hint">Любой бафф из магазина — крутись и забирай{mode === 'season' ? ' (инвентарь розыгрыша)' : ''}</div>
      <div className="wheel-wrap">
        <div className="wheel-pointer" aria-hidden />
        <div className="wheel" style={{ background: `conic-gradient(${gradient})`, transform: `rotate(${rotation}deg)` }}>
          {WHEEL_ITEMS.map((w, i) => {
            const angle = (i + 0.5) * WHEEL_SEG;
            const item = SHOP_ITEMS[w.itemId];
            return (
              <span key={w.itemId} className="wheel-icon" style={{ transform: `rotate(${angle}deg) translate(0, -78px) rotate(${-angle}deg)` }}>
                {itemBigIcon(item, 15)}
              </span>
            );
          })}
          <span className="wheel-hub">🎰</span>
        </div>
      </div>
      {prizeName && <div className="wheel-prize">Выпало: <b>{prizeName}</b> — активируй в «Мои баффы»</div>}
      <button className={`btn btn-primary btn-wheel ${spinning ? 'is-loading' : ''}`} disabled={spinning} onClick={() => void spin()}>
        {spinning ? 'КРУТИМ…' : <>КРУТИТЬ · {price}⭐</>}
      </button>
      {mode === 'season' && <div className="wheel-note">В розыгрыше прокрутка ×1.5 — бафф попадёт в инвентарь розыгрыша</div>}
    </div>
  );
}

export function ShopScreen() {
  const { state, setError, refresh, mode } = useStore();
  const [busy, setBusy] = useState<ShopItemId | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const running = useMemo(
    () => (state ? activeBuffs(state.buffs, now) : []),
    [state, now],
  );
  const owned = useMemo(() => new Map((state?.items ?? []).map((i) => [i.itemId, i.qty])), [state]);

  if (!state) return null;

  const buy = async (item: ShopItem) => {
    if (busy) return;
    setBusy(item.id);
    try {
      if (state.devMode) {
        await api.devBuy(item.id);
        haptic('success');
        setError(`[DEV] «${item.name}» добавлен в инвентарь`);
        await refresh();
        return;
      }
      const { url } = await api.shopInvoice(item.id);
      const status = await openInvoice(url);
      if (status === 'paid') {
        haptic('success');
        setError(`«${item.name}» куплен! Активируй его в инвентаре`);
        await refresh();
      } else if (status === 'failed') {
        setError('Оплата не прошла');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка покупки');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="screen shop-screen">
      <div className="screen-title">МАГАЗИН</div>
      <div className="screen-sub">Баффы за звёзды Telegram. Купленные баффы ждут активации в инвентаре.</div>

      <div className="shop-scroll">
      <WheelCard />
      <div className="buff-chips">
        {running.length > 0 ? (
          running.map((b) => <BuffChip key={b.category} itemId={b.itemId} expiresAt={b.expiresAt} now={now} />)
        ) : (
          <span className="buff-chips-empty">Нет активных баффов</span>
        )}
      </div>

      {SHOP_SECTIONS.map((section) => (
        <div className="shop-section" key={section.title}>
          <div className="shop-section-title">{section.title}</div>
          <div className="shop-grid">
            {section.ids.map((id) => {
              const item = SHOP_ITEMS[id];
              const qty = owned.get(item.id) ?? 0;
              return (
                <div
                  key={item.id}
                  className={`card shop-card shop-card-${item.category} ${
                    item.category === 'guarantee' ? 'shop-card-wide' : ''
                  } ${item.id === 'guarantee_mythic' ? 'shop-card-mythic' : ''}`}
                >
                  <div className="shop-art">
                    {itemBigIcon(item, item.category === 'guarantee' ? 40 : 46)}
                    {qty > 0 && <span className="shop-qty-badge">{qty}</span>}
                  </div>
                  <div className="shop-card-body">
                    <span className="shop-card-name">{item.name}</span>
                    <span className="shop-card-desc">{item.description}</span>
                    <button
                      className={`btn btn-shop ${busy === item.id ? 'is-loading' : ''}`}
                      disabled={busy !== null}
                      onClick={() => void buy(item)}
                    >
                      <IconStar size={13} />
                      {mode === 'season' ? seasonPriceStars(item) : item.priceStars}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {state.devMode && (
        <div className="shop-dev-hint">DEV-режим: покупки выдаются без оплаты звёздами.</div>
      )}
      </div>
    </div>
  );
}
