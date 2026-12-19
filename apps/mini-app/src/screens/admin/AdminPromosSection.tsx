import { useCallback, useEffect, useState } from 'react';
import {
  SHOP_CATALOG,
  SHOP_ITEMS,
  formatMoney,
  type AdminPromoCreateInput,
  type PromoCodeInfo,
  type PromoKind,
  type ShopItem,
  type ShopItemId,
} from '@burnomer/shared';
import { api } from '../../api';
import { useStore } from '../../state';
import { IconClose, IconCopy } from '../../components/Icons';
import { haptic } from '../../telegram';
import { AdminConfirmModal } from './AdminConfirmModal';
import { errorText } from './ui';

/** All shop items — including promo-only ones (гарантированная легендарка) */
const ALL_ITEMS: ShopItem[] = Object.values(SHOP_ITEMS);
const catalogIds = new Set(SHOP_CATALOG.map((i) => i.id));

function itemOptionLabel(item: ShopItem): string {
  return catalogIds.has(item.id) ? `${item.name} · ${item.priceStars}⭐` : `${item.name} · только промо`;
}

function promoTitle(p: PromoCodeInfo): string {
  if (p.kind === 'money') return `Деньги · ${formatMoney(p.amount)}`;
  if ((p.kind as string) === 'wheel') return `Колесо · ${p.amount} прокруток`;
  if (p.kind === 'pass') return '🎫 Платный пропуск пасса';
  const item = p.itemId ? SHOP_ITEMS[p.itemId] : undefined;
  return `Предмет · ${item ? item.name : p.itemId ?? '?'}${p.amount > 1 ? ` ×${p.amount}` : ''}`;
}

/** Human summary of a promo input for the confirmation modal */
function describePromoInput(input: AdminPromoCreateInput): string {
  if (input.kind === 'money') return `Деньги · ${formatMoney(input.amount ?? 0)}`;
  if (input.kind === 'pass') return '🎫 Платный пропуск текущего пасса';
  const item = input.itemId ? SHOP_ITEMS[input.itemId] : undefined;
  return `Предмет · ${item ? item.name : '?'}${(input.amount ?? 1) > 1 ? ` ×${input.amount}` : ''}`;
}

export function AdminPromosSection() {
  const { setError } = useStore();
  const [promos, setPromos] = useState<PromoCodeInfo[]>([]);
  const [kind, setKind] = useState<PromoKind>('money');
  const [itemId, setItemId] = useState<ShopItemId>('luck_x2');
  const [amount, setAmount] = useState('100000');
  const [qty, setQty] = useState('1');
  const [maxUses, setMaxUses] = useState('1');
  const [customCode, setCustomCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<PromoCodeInfo | null>(null);
  /** Filled promo waiting for the create confirmation */
  const [pendingCreate, setPendingCreate] = useState<AdminPromoCreateInput | null>(null);
  /** Promo row with the delete button pressed, waiting for confirmation */
  const [deleteCandidate, setDeleteCandidate] = useState<PromoCodeInfo | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setPromos((await api.adminPromos()).promos);
    } catch (e) {
      setError(errorText(e, 'Ошибка загрузки'));
    }
  }, [setError]);

  useEffect(() => {
    void load();
  }, [load]);

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      haptic('light');
      setError(`Скопировано: ${code}`);
    } catch {
      setError(code);
    }
  };

  const num = (v: string) => Number(v);

  /** Validate the form and open the create-confirmation modal */
  const requestCreate = () => {
    if (busy) return;
    if (kind === 'money' && (!Number.isFinite(num(amount)) || num(amount) < 1)) {
      setError('Укажите сумму от 1 ₽');
      return;
    }
    setCreated(null);
    setPendingCreate({
      kind,
      itemId: kind === 'item' ? itemId : null,
      amount: kind === 'money' ? num(amount) : kind === 'item' ? Math.max(1, num(qty) || 1) : 1,
      maxUses: Math.max(1, num(maxUses) || 1),
      code: customCode.trim() || undefined,
    });
  };

  const confirmCreate = async () => {
    if (!pendingCreate || busy) return;
    setBusy(true);
    try {
      const promo = await api.adminCreatePromo(pendingCreate);
      haptic('success');
      setCreated(promo);
      setPendingCreate(null);
      setCustomCode('');
      await load();
    } catch (e) {
      setError(errorText(e, 'Ошибка создания'));
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteCandidate || deleteBusy) return;
    setDeleteBusy(true);
    try {
      await api.adminDeletePromo(deleteCandidate.id);
      haptic('success');
      setDeleteCandidate(null);
      await load();
    } catch (e) {
      setError(errorText(e, 'Ошибка удаления'));
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="admin-section">
      <div className="screen-title">ПРОМОКОДЫ</div>
      <div className="screen-sub">Создание кодов и список активаций</div>

      <div className="card admin-create">
        <div className="modal-head">НОВЫЙ ПРОМОКОД</div>
        <div className="filter-chips">
          <button className={`filter-chip ${kind === 'money' ? 'on' : ''}`} onClick={() => setKind('money')}>
            💰 Деньги
          </button>
          <button className={`filter-chip ${kind === 'item' ? 'on' : ''}`} onClick={() => setKind('item')}>
            ⭐ Предмет
          </button>
          <button className={`filter-chip ${kind === 'pass' ? 'on' : ''}`} onClick={() => setKind('pass')}>
            🎫 Пасс
          </button>
        </div>

        {kind === 'money' ? (
          <div className="detail-row">
            <span>Сумма, ₽</span>
            <input
              className="price-input price-input-modal"
              type="number"
              inputMode="numeric"
              min={1}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
        ) : (
          <>
            {kind === 'item' && (
              <div className="detail-row">
                <span>Предмет</span>
                <select className="promo-select" value={itemId} onChange={(e) => setItemId(e.target.value as ShopItemId)}>
                  {ALL_ITEMS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {itemOptionLabel(item)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {kind === 'item' && (
              <div className="detail-row">
                <span>Количество</span>
                <input
                  className="price-input price-input-modal"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={100}
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                />
              </div>
            )}
          </>
        )}

        <div className="detail-row">
          <span>Активаций</span>
          <input
            className="price-input price-input-modal"
            type="number"
            inputMode="numeric"
            min={1}
            value={maxUses}
            onChange={(e) => setMaxUses(e.target.value)}
          />
        </div>
        <div className="detail-row">
          <span>Код (опц.)</span>
          <input
            className="price-input price-input-modal"
            type="text"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            maxLength={24}
            placeholder="случайный"
            value={customCode}
            onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
          />
        </div>

        <button
          className={`btn btn-primary btn-daily-claim ${busy ? 'is-loading' : ''}`}
          disabled={busy || (kind === 'money' && (!Number.isFinite(num(amount)) || num(amount) < 1))}
          onClick={requestCreate}
        >
          СОЗДАТЬ
        </button>

        {created && (
          <button className="promo-success promo-code-created" onClick={() => void copyCode(created.code)}>
            <span className="promo-success-icon">
              <IconCopy size={14} />
            </span>
            Код: <b>{created.code}</b> — нажмите, чтобы скопировать
          </button>
        )}
      </div>

      <div className="modal-head admin-list-head">ПРОМОКОДЫ ({promos.length})</div>
      {promos.length === 0 ? (
        <div className="empty-note">Промокодов ещё нет</div>
      ) : (
        <div className="admin-promo-list">
          {promos.map((p) => (
            <div className="card admin-promo-row" key={p.id}>
              <button className="admin-promo-code" onClick={() => void copyCode(p.code)}>
                {p.code}
              </button>
              <span className="admin-promo-title">{promoTitle(p)}</span>
              <span className={`admin-promo-uses ${p.uses >= p.maxUses ? 'is-exhausted' : ''}`}>
                {p.uses}/{p.maxUses}
              </span>
              <button className="admin-promo-del" title="Удалить промокод" onClick={() => setDeleteCandidate(p)}>
                <IconClose size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      {pendingCreate && (
        <AdminConfirmModal
          title="СОЗДАТЬ ПРОМОКОД?"
          danger={false}
          confirmLabel="СОЗДАТЬ"
          busy={busy}
          onConfirm={() => void confirmCreate()}
          onCancel={() => setPendingCreate(null)}
          lines={[
            <>Награда: <b>{describePromoInput(pendingCreate)}</b></>,
            <>Активаций: <b>{pendingCreate.maxUses}</b></>,
            <>Код: <b>{pendingCreate.code ?? 'случайный'}</b></>,
          ]}
        />
      )}

      {deleteCandidate && (
        <AdminConfirmModal
          title="УДАЛИТЬ ПРОМОКОД?"
          confirmLabel="УДАЛИТЬ"
          busy={deleteBusy}
          onConfirm={() => void confirmDelete()}
          onCancel={() => setDeleteCandidate(null)}
          lines={[
            <>Код: <b>{deleteCandidate.code}</b></>,
            <>Награда: <b>{promoTitle(deleteCandidate)}</b></>,
            <>
              Использований: <b>{deleteCandidate.uses}</b> из {deleteCandidate.maxUses}
            </>,
            'Промокод будет удалён навсегда — активировать его станет нельзя.',
          ]}
        />
      )}
    </div>
  );
}
