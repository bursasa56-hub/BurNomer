import { useEffect, useMemo, useState } from 'react';
import {
  SHOP_ITEMS,
  activeBuffs,
  seasonPriceStars,
  type ShopItem,
  type ShopItemId,
} from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { haptic, openInvoice } from '../telegram';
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
