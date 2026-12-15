import { useState } from 'react';
import type { OwnerGiftInfo, SeasonGiftAddInput, SeasonGiftInfo, SeasonGiftStatus } from '@burnomer/shared';
import { api } from '../../api';
import { useStore } from '../../state';
import { openTelegramLink } from '../../telegram';
import { IconClose } from '../../components/Icons';
import { useSeasonAdmin } from './useSeasonAdmin';
import { errorText } from './ui';

const GIFT_STATUS_TEXT: Record<SeasonGiftStatus, string> = {
  in_warehouse: 'На складе',
  assigned: 'Назначен',
  sent: 'Выдан',
  failed: 'Ошибка',
};

/** NFT warehouse of the bot: gifts waiting to become prizes + deposit flow */
export function SeasonWarehouseSection() {
  const { setError } = useStore();
  const { admin, act } = useSeasonAdmin();
  const [addOpen, setAddOpen] = useState(false);
  const [myGifts, setMyGifts] = useState<OwnerGiftInfo[] | null>(null);
  const [myGiftsLoading, setMyGiftsLoading] = useState(false);
  const [manualAdd, setManualAdd] = useState(false);
  const [giftForm, setGiftForm] = useState<SeasonGiftAddInput>({ giftId: '', name: '', details: '' });

  if (!admin) return <div className="empty-note">Загрузка…</div>;

  const warehouseGifts = admin.gifts.filter((g) => g.status !== 'sent');
  const sentCount = admin.gifts.length - warehouseGifts.length;

  const openDeposit = async () => {
    setAddOpen(true);
    setMyGifts(null);
    setManualAdd(false);
    setMyGiftsLoading(true);
    try {
      const res = await api.adminSeasonMyGifts();
      setMyGifts(res.gifts);
    } catch (e) {
      setError(errorText(e, 'Не удалось получить твои NFT'));
      setMyGifts([]);
    } finally {
      setMyGiftsLoading(false);
    }
  };

  return (
    <div className="admin-section season-admin">
      <div className="screen-title">СКЛАД NFT</div>
      <div className="screen-sub">
        Подарки, переданные боту{sentCount > 0 ? ` · выдано: ${sentCount}` : ''}
      </div>

      <div className="card">
        <div className="season-hint">Склад — это подарки, переданные боту. Обновляется автоматически</div>
        <button className="btn admin-reset-btn season-deposit-btn" onClick={() => void openDeposit()}>
          + ЗАКИНУТЬ NFT
        </button>
        {warehouseGifts.length === 0 ? (
          <div className="empty-note">Склад пуст — закинь первый подарок</div>
        ) : (
          <div className="inventory-grid">
            {warehouseGifts.map((g) => (
              <GiftCard key={g.id} gift={g} act={act} />
            ))}
          </div>
        )}
      </div>

      {addOpen && (
        <div className="modal-backdrop" onClick={() => setAddOpen(false)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setAddOpen(false)}>
              <IconClose size={14} />
            </button>
            <div className="modal-head">ЗАКИНУТЬ NFT</div>

            {myGiftsLoading && <div className="empty-note">Загружаю твои NFT…</div>}

            {!myGiftsLoading && myGifts !== null && (
              <>
                {myGifts.length === 0 && (
                  <div className="empty-note">
                    Уникальные NFT не найдены на твоём аккаунте. Если они есть — проверь настройки приватности
                    подарков в Telegram
                  </div>
                )}
                {myGifts.map((g) => (
                  <div className="season-gift-row" key={g.name}>
                    <b>🎁 {g.baseName}</b>
                    <span className="gift-meta">
                      {g.model} · {g.backdrop}
                    </span>
                    {g.onBot ? (
                      <span className="gift-badge gift-badge-in_warehouse">Уже на складе</span>
                    ) : (
                      <button className="btn gift-btn" onClick={() => openTelegramLink(`https://t.me/nft/${g.name}`)}>
                        Передать боту
                      </button>
                    )}
                  </div>
                ))}
                <div className="empty-note">
                  Нажми «Передать боту» — откроется подарок в Telegram, выбери «Передать» → @burnomer_bot (комиссия в
                  звёздах). После передачи вернись сюда — склад обновится сам
                </div>
              </>
            )}

            {!myGiftsLoading && manualAdd && (
              <>
                <input
                  className="price-input price-input-modal"
                  placeholder="gift_id"
                  value={giftForm.giftId}
                  onChange={(e) => setGiftForm({ ...giftForm, giftId: e.target.value })}
                />
                <input
                  className="price-input price-input-modal"
                  placeholder="Название"
                  value={giftForm.name}
                  onChange={(e) => setGiftForm({ ...giftForm, name: e.target.value })}
                />
                <input
                  className="price-input price-input-modal"
                  placeholder="Описание (модель/фон)"
                  value={giftForm.details ?? ''}
                  onChange={(e) => setGiftForm({ ...giftForm, details: e.target.value })}
                />
                <button
                  className="btn admin-reset-btn"
                  onClick={() =>
                    void act(async () => {
                      await api.adminSeasonAddGift(giftForm);
                      setGiftForm({ giftId: '', name: '', details: '' });
                      setAddOpen(false);
                    })
                  }
                >
                  ДОБАВИТЬ ВРУЧНУЮ
                </button>
              </>
            )}

            {!myGiftsLoading && (
              <button className="btn" onClick={() => setManualAdd((v) => !v)}>
                {manualAdd ? 'Скрыть ручной ввод' : 'Добавить вручную'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function GiftCard({
  gift,
  act,
}: {
  gift: SeasonGiftInfo;
  act: (fn: () => Promise<unknown>) => Promise<boolean>;
}) {
  const isPending = gift.status === 'assigned' && gift.seasonId === null;
  const badge = gift.tier ? `Т${gift.tier}` : GIFT_STATUS_TEXT[gift.status];
  return (
    <div className={`card inventory-card gift-card gift-${gift.status}`}>
      <div className="inventory-card-head">
        <span className="inventory-rarity" title={gift.name}>
          🎁 {gift.name}
        </span>
        <span className={`gift-badge gift-badge-${gift.status}`}>{badge}</span>
      </div>
      <div className="inventory-card-foot">
        <span className="gift-meta">
          {isPending ? 'след. розыгрыш' : GIFT_STATUS_TEXT[gift.status]}
          {gift.sentToUsername ? ` · @${gift.sentToUsername}` : ''}
        </span>
        {gift.failReason && <span className="season-gift-fail">{gift.failReason}</span>}
      </div>
      <div className="gift-actions">
        {gift.status === 'in_warehouse' && (
          <button className="btn gift-btn" onClick={() => void act(() => api.adminSeasonDeleteGift(gift.id))}>
            Удалить
          </button>
        )}
        {gift.status === 'failed' && (
          <>
            <button className="btn gift-btn" onClick={() => void act(() => api.adminSeasonRetryGift(gift.id))}>
              Повторить
            </button>
            <button className="btn gift-btn" onClick={() => void act(() => api.adminSeasonMarkGiftSent(gift.id))}>
              Выдан вручную
            </button>
          </>
        )}
        {gift.status === 'assigned' && gift.seasonId !== null && (
          <button className="btn gift-btn" onClick={() => void act(() => api.adminSeasonMarkGiftSent(gift.id))}>
            Выдан вручную
          </button>
        )}
      </div>
    </div>
  );
}
