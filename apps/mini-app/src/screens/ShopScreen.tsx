import { useEffect, useMemo, useRef, useState } from 'react';
import {
  SHOP_ITEMS,
  WHEEL_ITEMS,
  WHEEL_PRICE_STARS,
  WHEEL_SEASON_PRICE_STARS,
  priceWithDiscount,
  seasonPriceStars,
  type DiscountInfo,
  type DiscountTarget,
  type ShopItem,
  type ShopItemId,
} from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { haptic, openInvoice } from '../telegram';
import passBannerUrl from '../assets/pass-banner.png';
import { playSound } from '../sounds';
import { IconStar, IconPotion, IconSpeed, IconCoins, IconTargetArrow } from '../components/Icons';

function formatRemaining(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

// Цвет таблички-номера гаранта по редкости: эпик фиолетовый, мифик красный, легендарка жёлтый
const GUARANTEE_PLATE_COLOR: Record<string, string> = {
  guarantee_epic: '#c084fc',
  guarantee_mythic: '#f87171',
  guarantee_legendary: '#fbbf24',
};

/** Гаранты везде выглядят как номер-табличка с «???» вместо символов */
function GuaranteePlate({ item, size }: { item: ShopItem; size: number }) {
  const color = GUARANTEE_PLATE_COLOR[item.id] ?? '#c084fc';
  return (
    <span
      className="gplate"
      style={{
        color,
        borderColor: color,
        background: `${color}2e`,
        fontSize: Math.max(8, Math.round(size * 0.42)),
        borderWidth: Math.max(1, Math.round(size / 14)),
        borderRadius: Math.max(6, Math.min(14, Math.round(size / 3))),
        padding: `${Math.max(2, Math.round(size / 10))}px ${Math.max(4, Math.round(size / 4))}px`,
      }}
    >
      ???
    </span>
  );
}

export function itemBigIcon(item: ShopItem, size = 22) {
  if (item.category === 'guarantee') return <GuaranteePlate item={item} size={size} />;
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

// Контрастная палитра секторов заменена на цвета категорий магазина (WHEEL_CAT)

const WHEEL_SEG = 360 / WHEEL_ITEMS.length;
const WHEEL_SPIN_MS = 12_000;

/** cubic-bezier solver — тот же easing, что в CSS-переходе колеса */
function wheelEase(x: number): number {
  const x1 = 0.1, y1 = 0.75, x2 = 0.12, y2 = 1;
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  let t = x;
  for (let i = 0; i < 8; i++) {
    const err = sx(t) - x;
    if (Math.abs(err) < 1e-5) break;
    const d = dx(t);
    if (Math.abs(d) < 1e-6) break;
    t -= err / d;
  }
  return ((ay * t + by) * t + cy) * t;
}

// Плоские цвета секторов колеса (по категориям магазина)
const WHEEL_SLICE: Record<ShopItem['category'], string> = {
  luck: '#66bb6a',
  speed: '#f2c14c',
  money: '#e5696e',
  guarantee: '#9575cd',
  wheel: '#e9ebf2',
};

function wheelSub(item: ShopItem): string {
  if (item.category === 'guarantee') return 'след.крутка';
  return `${(item.durationMs ?? 0) / 60_000} мин`;
}

/** Деньги на колесе — значок рубля, остальные — иконки баффов */
function wheelIcon(item: ShopItem, size: number) {
  if (item.category === 'money') return <span className="wheel-ruble">₽</span>;
  return itemBigIcon(item, size);
}

/** Колесо фортуны — первый блок магазина. Прокрутка за звёзды: выпадает
 *  случайный бафф из магазина (дорогие — редко). Приз выбирает сервер ДО
 *  оплаты, после оплаты колесо докручивается до настоящего результата.
 *  Промокоды дают бесплатные прокрутки — тратятся первыми */
function WheelCard() {
  const { state, refresh, mode, setError } = useStore();
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [prize, setPrize] = useState<ShopItemId | null>(null);
  const busyRef = useRef(false);
  const wheelRef = useRef<HTMLDivElement>(null);
  /** Приз текущей прокрутки — раскрывается по окончании анимации */
  const revealRef = useRef<(() => void) | null>(null);
  const safetyRef = useRef<number | null>(null);
  const tickRafRef = useRef<number>(0);

  // приз — строго по ОКОНЧАНИИ анимации: колесо никогда не обрывается
  useEffect(() => {
    const el = wheelRef.current;
    if (!el) return;
    const onEnd = (e: TransitionEvent) => {
      if (e.propertyName !== 'transform') return;
      if (busyRef.current && revealRef.current) revealRef.current();
    };
    el.addEventListener('transitionend', onEnd);
    return () => el.removeEventListener('transitionend', onEnd);
  }, []);

  const freeSpins = state?.user.wheelSpins ?? 0;
  const price = mode === 'season' ? WHEEL_SEASON_PRICE_STARS : WHEEL_PRICE_STARS;
  const finalPrice = priceWithDiscount(price, (state?.discounts ?? []) as DiscountInfo[], 'wheel');
  // плоские цветные сектора с тонкими светлыми пробелами между ними
  const gradient = WHEEL_ITEMS.map((w, i) => {
    const from = i * WHEEL_SEG;
    const to = (i + 1) * WHEEL_SEG;
    return `${WHEEL_SLICE[SHOP_ITEMS[w.itemId].category]} ${from}deg ${to - 1.4}deg, #e9ebf2 ${to - 1.4}deg ${to}deg`;
  }).join(', ');

  // Idle: the wheel rotates slowly and continuously (rAF, ~4°/s). It stops
  // while a spin runs and after landing — so the prize stays under the
  // pointer; re-entering the section starts the idle rotation again
  useEffect(() => {
    if (spinning || prize) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(100, now - last);
      last = now;
      setRotation((r) => (r + dt * 0.004) % 360);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [spinning, prize]);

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
      // крутка — ТОЛЬКО после оплаты (или бесплатная прокрутка / dev-режим):
      // 12 секунд, 15 оборотов от ТЕКУЩЕГО угла (idle-вращение известно точно)
      const idx = WHEEL_ITEMS.findIndex((w) => w.itemId === res.itemId);
      const center = (idx + 0.5) * WHEEL_SEG;
      const current = ((rotation % 360) + 360) % 360;
      const target = (360 - center) % 360;
      const total = 360 * 15 + ((target - current + 360) % 360);
      haptic('medium');
      setRotation(rotation + total);

      // щелчки синхронны с прохождением стрелки по секторам: каждый кадр
      // считаем угол по тому же easing, что в CSS-переходе, и тикаем при
      // пересечении границы сектора (на высокой скорости щелчки сливаются
      // в гул, как у настоящего колеса)
      const t0 = performance.now();
      let lastSlice = Math.floor(((360 - current) % 360) / WHEEL_SEG);
      let lastTick = 0;
      const tickLoop = (now: number) => {
        const p = Math.min(1, (now - t0) / WHEEL_SPIN_MS);
        const angle = (current + total * wheelEase(p)) % 360;
        const slice = Math.floor(((360 - angle) % 360) / WHEEL_SEG);
        if (slice !== lastSlice) {
          lastSlice = slice;
          if (now - lastTick >= 45) {
            playSound('wheelTick', 0.6);
            lastTick = now;
          }
        }
        if (p < 1) tickRafRef.current = requestAnimationFrame(tickLoop);
      };
      tickRafRef.current = requestAnimationFrame(tickLoop);

      // приз показывается по ОКОНЧАНИИ анимации (transitionend выше).
      // Таймер 13.5 с — только страховка на случай зависшего WebView
      revealRef.current = () => {
        busyRef.current = false;
        cancelAnimationFrame(tickRafRef.current);
        playSound('reveal', 0.85);
        haptic('success');
        setPrize(res.itemId);
        setSpinning(false);
        void refresh();
      };
      if (safetyRef.current) window.clearTimeout(safetyRef.current);
      safetyRef.current = window.setTimeout(() => {
        if (busyRef.current && revealRef.current) revealRef.current();
      }, 13500);
    } catch (e) {
      cancelAnimationFrame(tickRafRef.current);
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
        <div className="wheel-rim" aria-hidden />
        <div className="wheel-pointer" aria-hidden />
        <div
          ref={wheelRef}
          className="wheel"
          style={{
            background: `conic-gradient(${gradient})`,
            transform: `rotate(${rotation}deg)`,
            transition: spinning ? 'transform 12s cubic-bezier(0.1, 0.75, 0.12, 1)' : 'none',
          }}
        >
          {WHEEL_ITEMS.map((w, i) => {
            const angle = (i + 0.5) * WHEEL_SEG;
            const item = SHOP_ITEMS[w.itemId];
            return (
              <span key={w.itemId} style={{ display: 'contents' }}>
                {/* белая точка у обода */}
                <span className="wheel-dot" style={{ transform: `rotate(${angle}deg) translate(0, -134px)` }} aria-hidden />
                {/* бафф на белом бейдже, «смотрит» в центр другой стороной */}
                <span
                  className="wheel-slice-badge"
                  style={{ transform: `rotate(${angle}deg) translate(0, -104px)` }}
                >
                  <span style={{ color: WHEEL_SLICE[item.category], display: 'flex' }}>{wheelIcon(item, 26)}</span>
                </span>
              </span>
            );
          })}
        </div>
        <div className="wheel-hub">
          {prize ? (
            <>
              <span className="wheel-hub-icon" style={{ color: WHEEL_SLICE[SHOP_ITEMS[prize].category] }}>
                {wheelIcon(SHOP_ITEMS[prize], 30)}
              </span>
              <span className="wheel-hub-name">
                {SHOP_ITEMS[prize].category === 'money' ? '2х деньги' : SHOP_ITEMS[prize].name}
              </span>
              <span className="wheel-hub-sub">{wheelSub(SHOP_ITEMS[prize])}</span>
            </>
          ) : (
            <span className="wheel-hub-skeleton" aria-hidden>
              <i />
              <i />
              <i />
            </span>
          )}
        </div>
      </div>
      {prizeName && <div className="wheel-prize">Выпало: <b>{prizeName}</b> — активируй в «Мои баффы»</div>}
      <button className={`btn btn-primary btn-wheel ${spinning ? 'is-loading' : ''}`} disabled={spinning} onClick={() => void spin()}>
        {spinning
          ? 'КРУТИМ…'
          : freeSpins > 0
            ? <>КРУТИТЬ · БЕСПЛАТНО{freeSpins > 1 ? ` ×${freeSpins}` : ''}</>
            : (
              <>
                КРУТИТЬ ·{' '}
                {finalPrice !== price && <s className="shop-price-old">{price}⭐</s>}
                {finalPrice}⭐
              </>
            )}
      </button>
      {freeSpins > 0 && <div className="wheel-note">Бесплатных прокруток: {freeSpins} — по промокоду</div>}
      {freeSpins === 0 && mode === 'season' && <div className="wheel-note">В розыгрыше прокрутка ×1.5 — бафф попадёт в инвентарь розыгрыша</div>}
    </div>
  );
}

function PassShopCard({ onOpenPass }: { onOpenPass(): void }) {
  const { state, refresh, setError } = useStore();
  const [busy, setBusy] = useState(false);
  const [prices, setPrices] = useState<{ p: number; o: number } | null>(null);
  const premium = state?.passPremium ?? false;

  useEffect(() => {
    api
      .passScreen()
      .then((d) => d.pass && setPrices({ p: d.premiumPrice, o: d.premiumOriginal }))
      .catch(() => {});
  }, []);

  const buy = async () => {
    if (busy || premium) return;
    setBusy(true);
    try {
      if (state?.devMode) {
        await api.passPremiumDev();
        setError('[DEV] Платный пропуск активирован');
      } else {
        const { url } = await api.passPremiumInvoice();
        const status = await openInvoice(url);
        if (status === 'paid') setError('Платный пропуск активирован!');
        else if (status === 'failed') setError('Оплата не прошла');
      }
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка покупки');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="card shop-card shop-card-wide pass-shop-card"
      onClick={() => {
        haptic('light');
        onOpenPass();
      }}
    >
      <img className="pass-shop-banner" src={passBannerUrl} alt="BurPass" />
      <div className="shop-card-body">
        <span className="shop-card-name">Платный пропуск</span>
        <span className="shop-card-desc">Премиум-награды на всех уровнях · нажми, чтобы открыть пасс</span>
        <button
          className={`btn btn-shop ${busy ? 'is-loading' : ''}`}
          disabled={busy || premium}
          onClick={(e) => {
            e.stopPropagation();
            void buy();
          }}
        >
          <IconStar size={13} />
          {premium ? (
            'КУПЛЕН ✓'
          ) : prices ? (
            prices.p !== prices.o ? (
              <>
                <s className="shop-price-old">{prices.o}</s>
                {prices.p}
              </>
            ) : (
              <>{prices.o}</>
            )
          ) : (
            '1000'
          )}
        </button>
      </div>
    </div>
  );
}

/** Подарок другу: ник → найти игрок → оплатить звёздами → награда получателю */
export function GiftModal({
  title,
  price,
  busy,
  onGift,
  onClose,
}: {
  title: string;
  price: number;
  busy: boolean;
  /** runs the payment/credit flow; toasts handled by the parent */
  onGift(recipient: { id: number; username: string }): void;
  onClose(): void;
}) {
  const { setError } = useStore();
  const [username, setUsername] = useState('');
  const [recipient, setRecipient] = useState<{ id: number; username: string } | null>(null);
  const [looking, setLooking] = useState(false);

  const lookup = async () => {
    if (looking || username.trim().length < 3) return;
    setLooking(true);
    setRecipient(null);
    try {
      const r = await api.giftLookup(username.trim());
      haptic('light');
      setRecipient(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Игрок не найден');
    } finally {
      setLooking(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">🎁 {title}</div>
        <div className="pass-edit-meta">
          <label>
            Юзернейм получателя
            <div className="gift-lookup-row">
              <input
                type="text"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={32}
                placeholder="@username"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value.replace(/^@/, ''));
                  setRecipient(null);
                }}
              />
              <button className="btn" disabled={looking || username.trim().length < 3} onClick={() => void lookup()}>
                Найти
              </button>
            </div>
          </label>
          {recipient && (
            <div className="gift-found">
              🎯 Получатель: <b>@{recipient.username}</b>
            </div>
          )}
        </div>
        <button
          className="btn btn-primary"
          disabled={busy || !recipient}
          onClick={() => recipient && onGift(recipient)}
        >
          🎁 ПОДАРИТЬ ЗА {price}⭐
        </button>
        <div className="gift-note">Подарок попадёт к получателю сразу после оплаты.</div>
      </div>
    </div>
  );
}

export function ShopScreen({ onOpenPass }: { onOpenPass(): void }) {
  const { state, setError, refresh, mode } = useStore();
  const [busy, setBusy] = useState<ShopItemId | null>(null);
  const [giftItem, setGiftItem] = useState<ShopItem | null>(null);
  const [giftBusy, setGiftBusy] = useState(false);

  const giftItemTo = async (rec: { id: number; username: string }) => {
    if (giftBusy) return;
    setGiftBusy(true);
    try {
      if (state?.devMode) {
        await api.giftDev(giftItem!.id, rec.id);
        haptic('success');
        setError(`[DEV] Подарок «${giftItem!.name}» отправлен @${rec.username}`);
      } else {
        const { url } = await api.giftInvoice(giftItem!.id, rec.id);
        const status = await openInvoice(url);
        if (status === 'paid') {
          haptic('success');
          setError(`🎁 Подарок «${giftItem!.name}» отправлен @${rec.username}!`);
        } else if (status === 'failed') {
          setError('Оплата не прошла');
        } else {
          setGiftBusy(false);
          return;
        }
      }
      await refresh();
      setGiftItem(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка подарка');
    } finally {
      setGiftBusy(false);
    }
  };

  const owned = useMemo(() => new Map((state?.items ?? []).map((i) => [i.itemId, i.qty])), [state]);

  const discounts = (state?.discounts ?? []) as DiscountInfo[];
  const itemPrice = (base: number, target: DiscountTarget) => priceWithDiscount(base, discounts, target);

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
      {state.passActive && mode !== 'season' && <PassShopCard onOpenPass={onOpenPass} />}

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
                    <div className="shop-buy-row">
                      <button
                        className="btn btn-gift"
                        title="Подарить другу"
                        disabled={busy !== null}
                        onClick={() => setGiftItem(item)}
                      >
                        🎁
                      </button>
                      <button
                        className={`btn btn-shop ${busy === item.id ? 'is-loading' : ''}`}
                        disabled={busy !== null}
                        onClick={() => void buy(item)}
                      >
                        <IconStar size={13} />
                        {(() => {
                          const base = mode === 'season' ? seasonPriceStars(item) : item.priceStars;
                          const price = itemPrice(base, `item:${item.id}`);
                          return price !== base ? (
                            <>
                              <s className="shop-price-old">{base}</s>
                              {price}
                            </>
                          ) : (
                            price
                          );
                        })()}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {giftItem && mode !== 'season' && (
        <GiftModal
          title={`ПОДАРИТЬ «${giftItem.name.toUpperCase()}»`}
          price={itemPrice(giftItem.priceStars, `item:${giftItem.id}`)}
          busy={giftBusy}
          onGift={(rec) => void giftItemTo(rec)}
          onClose={() => setGiftItem(null)}
        />
      )}
      {state.devMode && (
        <div className="shop-dev-hint">DEV-режим: покупки выдаются без оплаты звёздами.</div>
      )}
      </div>
    </div>
  );
}
