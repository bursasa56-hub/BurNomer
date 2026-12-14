import { useCallback, useEffect, useState } from 'react';
import {
  SHOP_CATALOG,
  SHOP_ITEMS,
  formatMoney,
  type AdminBroadcastResult,
  type AdminPlayerPreview,
  type AdminPromoCreateInput,
  type AdminResetResult,
  type AdminStats,
  type BroadcastTemplateInfo,
  type PromoCodeInfo,
  type PromoKind,
  type ShopItemId,
  type SeasonPublicInfo,
} from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { IconCopy, IconClose } from '../components/Icons';
import { haptic } from '../telegram';
import type { ProfileSection } from './ProfileScreen';

interface AdminScreenProps {
  setSection: (s: ProfileSection) => void;
}

function promoTitle(p: PromoCodeInfo): string {
  if (p.kind === 'money') return `Деньги · ${formatMoney(p.amount)}`;
  const item = p.itemId ? SHOP_ITEMS[p.itemId] : undefined;
  return `Предмет · ${item ? item.name : p.itemId ?? '?'}${p.amount > 1 ? ` ×${p.amount}` : ''}`;
}

export function AdminScreen({ setSection }: AdminScreenProps) {
  const { setError } = useStore();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [promos, setPromos] = useState<PromoCodeInfo[]>([]);

  // Season mode: public info + start flow
  const [seasonInfo, setSeasonInfo] = useState<SeasonPublicInfo | null>(null);
  const [duration, setDuration] = useState(7);
  const [confirmStart, setConfirmStart] = useState(false);
  const [seasonStarted, setSeasonStarted] = useState(false);
  const [seasonBusy, setSeasonBusy] = useState(false);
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

  // Reset player progress flow: username → preview → confirm
  const [resetUsername, setResetUsername] = useState('');
  const [resetCandidate, setResetCandidate] = useState<AdminPlayerPreview | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetDone, setResetDone] = useState<AdminResetResult | null>(null);

  // Admin broadcast flow: text → confirm → send
  const [broadcastText, setBroadcastText] = useState('');
  const [attachButton, setAttachButton] = useState(false);
  const [templates, setTemplates] = useState<BroadcastTemplateInfo[]>([]);
  const [pendingBroadcast, setPendingBroadcast] = useState<{ text: string; attachButton: boolean } | null>(null);
  const [broadcastBusy, setBroadcastBusy] = useState(false);
  const [broadcastResult, setBroadcastResult] = useState<AdminBroadcastResult | null>(null);

  // Auto-broadcast schedule
  const [scheduleText, setScheduleText] = useState('');
  const [scheduleTime, setScheduleTime] = useState('12:00');
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleSaved, setScheduleSaved] = useState<{ text: string; timeHm: string; enabled: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, p, t, sch, season] = await Promise.all([
        api.adminStats(),
        api.adminPromos(),
        api.adminTemplates(),
        api.adminSchedule(),
        api.seasonPublic(),
      ]);
      setStats(s);
      setPromos(p.promos);
      setTemplates(t.templates);
      setSeasonInfo(season);
      if (sch.schedule) {
        setScheduleText(sch.schedule.text);
        setScheduleTime(sch.schedule.timeHm);
        setScheduleEnabled(sch.schedule.enabled);
        setScheduleSaved(sch.schedule);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка загрузки');
    }
  }, [setError]);

  useEffect(() => {
    void load();
  }, [load]);

  const actStart = async () => {
    if (seasonBusy) return;
    setSeasonBusy(true);
    try {
      await api.adminSeasonStart(duration);
      haptic('success');
      setSeasonStarted(true);
      setConfirmStart(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка запуска розыгрыша');
    } finally {
      setSeasonBusy(false);
    }
  };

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
      amount: kind === 'money' ? num(amount) : Math.max(1, num(qty) || 1),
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
      setError(e instanceof Error ? e.message : 'Ошибка создания');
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
      setError(e instanceof Error ? e.message : 'Ошибка удаления');
    } finally {
      setDeleteBusy(false);
    }
  };

  /** Human summary of a promo input for the confirmation modal */
  const describePromoInput = (input: AdminPromoCreateInput): string => {
    if (input.kind === 'money') return `Деньги · ${formatMoney(input.amount ?? 0)}`;
    const item = input.itemId ? SHOP_ITEMS[input.itemId] : undefined;
    return `Предмет · ${item ? item.name : '?'}${(input.amount ?? 1) > 1 ? ` ×${input.amount}` : ''}`;
  };

  const findResetPlayer = async () => {
    const username = resetUsername.trim();
    if (!username || resetBusy) return;
    setResetBusy(true);
    setResetCandidate(null);
    setConfirmReset(false);
    setResetDone(null);
    try {
      const preview = await api.adminFindUser(username);
      haptic('light');
      setResetCandidate(preview);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Игрок не найден');
    } finally {
      setResetBusy(false);
    }
  };

  const doReset = async () => {
    if (!resetCandidate || resetBusy) return;
    setResetBusy(true);
    try {
      const result = await api.adminResetAccount(resetCandidate.username);
      haptic('success');
      setResetDone(result);
      setResetCandidate(null);
      setConfirmReset(false);
      setResetUsername('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка сброса');
    } finally {
      setResetBusy(false);
    }
  };

  const confirmBroadcast = async () => {
    if (!pendingBroadcast || broadcastBusy) return;
    setBroadcastBusy(true);
    try {
      const res = await api.adminBroadcast(pendingBroadcast.text, pendingBroadcast.attachButton);
      haptic('success');
      setBroadcastResult(res);
      setBroadcastText('');
      setPendingBroadcast(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка рассылки');
      setPendingBroadcast(null);
    } finally {
      setBroadcastBusy(false);
    }
  };

  const saveTemplate = async () => {
    const text = broadcastText.trim();
    if (text.length === 0) return;
    try {
      await api.adminCreateTemplate(text, attachButton);
      haptic('light');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка сохранения');
    }
  };

  const removeTemplate = async (id: number) => {
    try {
      await api.adminDeleteTemplate(id);
      haptic('light');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка удаления');
    }
  };

  const saveSchedule = async () => {
    if (scheduleBusy) return;
    setScheduleBusy(true);
    try {
      const res = await api.adminSetSchedule(scheduleText, scheduleTime, scheduleEnabled);
      haptic('success');
      if (res.schedule) setScheduleSaved(res.schedule);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка сохранения');
    } finally {
      setScheduleBusy(false);
    }
  };

  return (
    <div className="screen">
      <div className="screen-title">АДМИН-ПАНЕЛЬ</div>
      <div className="screen-sub">Статистика бота и промокоды</div>

      <div className="card admin-season-card">
        <div className="shop-section-title">РОЗЫГРЫШ</div>
        {seasonInfo?.season?.status === 'active' ? (
          <button className="btn admin-reset-btn" onClick={() => setSection('season-admin')}>ОТКРЫТЬ АДМИНКУ РОЗЫГРЫША</button>
        ) : (
          <div>
            <p>Розыгрыш не активен. Запусти новый:</p>
            <div className="season-duration">
              {[3, 7, 14].map((d) => (
                <button key={d} className={`btn season-dur ${duration === d ? 'active' : ''}`} onClick={() => setDuration(d)}>{d} дней</button>
              ))}
            </div>
            {confirmStart ? (
              <div className="season-actions">
                <p>Запустить розыгрыш на {duration} дней? Игроки получат объявление.</p>
                <button className={`btn admin-reset-btn ${seasonBusy ? 'is-loading' : ''}`} disabled={seasonBusy} onClick={() => void actStart()}>ПОДТВЕРДИТЬ</button>
                <button className="btn" onClick={() => setConfirmStart(false)}>Отмена</button>
              </div>
            ) : (
              <button className="btn admin-reset-btn" onClick={() => setConfirmStart(true)}>ЗАПУСТИТЬ РОЗЫГРЫШ</button>
            )}
            {seasonStarted && <button className="btn" onClick={() => setSection('season-admin')}>Открыть админку розыгрыша</button>}
          </div>
        )}
      </div>

      {confirmStart && (
        <div className="modal-backdrop" onClick={() => setConfirmStart(false)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setConfirmStart(false)}>✕</button>
            <div className="modal-head">ЗАПУСК РОЗЫГРЫША</div>
            <p>Розыгрыш на <b>{duration} дней</b>. Всем игрокам придёт объявление, балансы обнулятся.</p>
            <div className="card-actions">
              <button className={`btn admin-reset-btn ${seasonBusy ? 'is-loading' : ''}`} disabled={seasonBusy} onClick={() => void actStart()}>ЗАПУСТИТЬ РОЗЫГРЫШ</button>
              <button className="btn" onClick={() => setConfirmStart(false)}>Отмена</button>
            </div>
          </div>
        </div>
      )}

      <div className="stat-grid">
        <div className="card stat-card">
          <span className="stat-value">{stats?.users ?? '—'}</span>
          <span className="stat-label">Игроков (+{stats?.newUsers24h ?? 0} за 24ч)</span>
        </div>
        <div className="card stat-card">
          <span className="stat-value">{stats?.spins ?? '—'}</span>
          <span className="stat-label">Круток (+{stats?.spins24h ?? 0} за 24ч)</span>
        </div>
        <div className="card stat-card">
          <span className="stat-value">{stats?.plates ?? '—'}</span>
          <span className="stat-label">Номеров у игроков</span>
        </div>
        <div className="card stat-card">
          <span className="stat-value">{stats?.activeListings ?? '—'}</span>
          <span className="stat-label">Активных лотов</span>
        </div>
        <div className="card stat-card">
          <span className="stat-value">{stats?.marketSales ?? '—'}</span>
          <span className="stat-label">Продаж на рынке</span>
        </div>
        <div className="card stat-card">
          <span className="stat-value">{stats ? formatMoney(stats.totalSold) : '—'}</span>
          <span className="stat-label">Всего продано на</span>
        </div>
      </div>

      <div className="card admin-create">
        <div className="modal-head">НОВЫЙ ПРОМОКОД</div>
        <div className="filter-chips">
          <button className={`filter-chip ${kind === 'money' ? 'on' : ''}`} onClick={() => setKind('money')}>
            💰 Деньги
          </button>
          <button className={`filter-chip ${kind === 'item' ? 'on' : ''}`} onClick={() => setKind('item')}>
            ⭐ Предмет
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
            <div className="detail-row">
              <span>Предмет</span>
              <select
                className="promo-select"
                value={itemId}
                onChange={(e) => setItemId(e.target.value as ShopItemId)}
              >
                {SHOP_CATALOG.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.priceStars}⭐
                  </option>
                ))}
              </select>
            </div>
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

      <div className="card admin-reset">
        <div className="modal-head">СБРОС ОСНОВНОГО АККАУНТА</div>
        <div className="empty-note">Обнуляет только основной режим — сезонный аккаунт игрока не затрагивается</div>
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
            value={resetUsername}
            onChange={(e) => {
              setResetUsername(e.target.value.replace(/^@/, ''));
              setResetCandidate(null);
              setConfirmReset(false);
              setResetDone(null);
            }}
          />
        </div>
        <button
          className={`btn btn-keep ${resetBusy ? 'is-loading' : ''}`}
          disabled={resetBusy || resetUsername.trim().length < 3}
          onClick={() => void findResetPlayer()}
        >
          НАЙТИ ИГРОКА
        </button>

        {resetCandidate && !confirmReset && (
          <>
            <div className="admin-reset-preview">
              <span>
                Игрок: <b>@{resetCandidate.username}</b> (ID {resetCandidate.id})
              </span>
              <span>
                Баланс: <b>{formatMoney(resetCandidate.balance)}</b>
              </span>
              <span>
                Номеров: <b>{resetCandidate.plates}</b> · круток: <b>{resetCandidate.spins}</b> · продано на:{' '}
                <b>{formatMoney(resetCandidate.totalSold)}</b>
              </span>
            </div>
            <button className="btn admin-reset-btn" onClick={() => setConfirmReset(true)}>
              СБРОСИТЬ ПРОГРЕСС
            </button>
          </>
        )}

        {resetDone && (
          <div className="admin-reset-preview">
            <span>
              ✅ Прогресс <b>@{resetDone.username}</b> обнулён
            </span>
            <span>
              Списано: <b>{formatMoney(resetDone.clearedBalance)}</b> · удалено номеров:{' '}
              <b>{resetDone.removedPlates}</b> · круток: <b>{resetDone.removedSpins}</b>
            </span>
          </div>
        )}
      </div>

      <div className="card admin-broadcast">
        <div className="modal-head">РАССЫЛКА ВСЕМ ИГРОКАМ</div>

        {templates.length > 0 && (
          <>
            <div className="admin-tpl-head">ШАБЛОНЫ</div>
            <div className="admin-tpl-list">
              {templates.map((t) => (
                <div className="admin-tpl-row" key={t.id}>
                  <button
                    className="admin-tpl-chip"
                    onClick={() => {
                      setBroadcastText(t.text);
                      setAttachButton(t.attachButton);
                      setBroadcastResult(null);
                    }}
                  >
                    {t.text.length > 42 ? `${t.text.slice(0, 42)}…` : t.text}
                    {t.attachButton && <span className="admin-tpl-btn-flag">кнопка</span>}
                  </button>
                  <button className="admin-promo-del" title="Удалить шаблон" onClick={() => void removeTemplate(t.id)}>
                    <IconClose size={12} />
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        <textarea
          className="admin-broadcast-text"
          placeholder="Текст сообщения для всех игроков…"
          maxLength={3500}
          rows={4}
          value={broadcastText}
          onChange={(e) => {
            setBroadcastText(e.target.value);
            setBroadcastResult(null);
          }}
        />
        <label className="admin-check">
          <input
            type="checkbox"
            checked={attachButton}
            onChange={(e) => setAttachButton(e.target.checked)}
          />
          <span>Добавить кнопку «Открыть BurNomer» под постом</span>
        </label>
        <div className="admin-broadcast-meta">
          {broadcastText.length}/3500 · получателей: {stats?.users ?? '—'}
        </div>
        <div className="admin-broadcast-actions">
          <button
            className={`btn btn-primary ${broadcastBusy ? 'is-loading' : ''}`}
            disabled={broadcastBusy || broadcastText.trim().length === 0}
            onClick={() => {
              haptic('light');
              setPendingBroadcast({ text: broadcastText.trim(), attachButton });
            }}
          >
            ОТПРАВИТЬ
          </button>
          <button
            className="btn btn-keep"
            disabled={broadcastBusy || broadcastText.trim().length === 0}
            onClick={() => void saveTemplate()}
          >
            В ШАБЛОНЫ
          </button>
        </div>
        {broadcastResult && (
          <div className="admin-reset-preview">
            <span>
              ✅ Доставлено: <b>{broadcastResult.sent}</b> из {broadcastResult.total}
            </span>
          </div>
        )}
      </div>

      <div className="card admin-schedule">
        <div className="modal-head">АВТОРАССЫЛКА ПО ВРЕМЕНИ (МСК)</div>
        <textarea
          className="admin-broadcast-text"
          placeholder="Текст авторассылки…"
          maxLength={3500}
          rows={3}
          value={scheduleText}
          onChange={(e) => setScheduleText(e.target.value)}
        />
        <div className="detail-row">
          <span>Время (МСК)</span>
          <input
            className="price-input price-input-modal"
            type="time"
            value={scheduleTime}
            onChange={(e) => setScheduleTime(e.target.value)}
          />
        </div>
        <label className="admin-check">
          <input
            type="checkbox"
            checked={scheduleEnabled}
            onChange={(e) => setScheduleEnabled(e.target.checked)}
          />
          <span>Включить авторассылку (раз в сутки)</span>
        </label>
        <button
          className={`btn btn-primary ${scheduleBusy ? 'is-loading' : ''}`}
          disabled={scheduleBusy || scheduleText.trim().length === 0}
          onClick={() => void saveSchedule()}
        >
          СОХРАНИТЬ
        </button>
        {scheduleSaved && (
          <div className="admin-reset-preview">
            <span>
              {scheduleSaved.enabled ? '✅ Авторассылка включена' : '⚠️ Авторассылка выключена'} ·{' '}
              <b>{scheduleSaved.timeHm} МСК</b>
            </span>
          </div>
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
              <button
                className="admin-promo-del"
                title="Удалить промокод"
                onClick={() => setDeleteCandidate(p)}
              >
                <IconClose size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      {pendingCreate && (
        <div className="modal-backdrop" onClick={() => !busy && setPendingCreate(null)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => !busy && setPendingCreate(null)}>
              <IconClose size={14} />
            </button>
            <div className="modal-head">СОЗДАТЬ ПРОМОКОД?</div>
            <div className="admin-reset-preview">
              <span>
                Награда: <b>{describePromoInput(pendingCreate)}</b>
              </span>
              <span>
                Активаций: <b>{pendingCreate.maxUses}</b>
              </span>
              <span>
                Код: <b>{pendingCreate.code ?? 'случайный'}</b>
              </span>
            </div>
            <div className="card-actions">
              <button
                className={`btn btn-primary ${busy ? 'is-loading' : ''}`}
                disabled={busy}
                onClick={() => void confirmCreate()}
              >
                СОЗДАТЬ
              </button>
              <button className="btn btn-keep" disabled={busy} onClick={() => setPendingCreate(null)}>
                ОТМЕНА
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteCandidate && (
        <div className="modal-backdrop" onClick={() => !deleteBusy && setDeleteCandidate(null)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => !deleteBusy && setDeleteCandidate(null)}>
              <IconClose size={14} />
            </button>
            <div className="modal-head">УДАЛИТЬ ПРОМОКОД?</div>
            <div className="admin-reset-preview">
              <span>
                Код: <b>{deleteCandidate.code}</b>
              </span>
              <span>
                Награда: <b>{promoTitle(deleteCandidate)}</b>
              </span>
              <span>
                Использований: <b>{deleteCandidate.uses}</b> из {deleteCandidate.maxUses}
              </span>
              <span>Промокод будет удалён навсегда — активировать его станет нельзя.</span>
            </div>
            <div className="card-actions">
              <button
                className={`btn admin-reset-btn ${deleteBusy ? 'is-loading' : ''}`}
                disabled={deleteBusy}
                onClick={() => void confirmDelete()}
              >
                УДАЛИТЬ
              </button>
              <button className="btn btn-keep" disabled={deleteBusy} onClick={() => setDeleteCandidate(null)}>
                ОТМЕНА
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingBroadcast !== null && (
        <div className="modal-backdrop" onClick={() => !broadcastBusy && setPendingBroadcast(null)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => !broadcastBusy && setPendingBroadcast(null)}>
              <IconClose size={14} />
            </button>
            <div className="modal-head">ОТПРАВИТЬ РАССЫЛКУ?</div>
            <div className="admin-reset-preview">
              <span>
                Получателей: <b>{stats?.users ?? 0}</b>
              </span>
              <span>
                Кнопка мини-аппа: <b>{pendingBroadcast.attachButton ? 'да' : 'нет'}</b>
              </span>
              <span>Текст:</span>
              <span className="admin-broadcast-preview-text">{pendingBroadcast.text}</span>
            </div>
            <div className="card-actions">
              <button
                className={`btn btn-primary ${broadcastBusy ? 'is-loading' : ''}`}
                disabled={broadcastBusy}
                onClick={() => void confirmBroadcast()}
              >
                ОТПРАВИТЬ
              </button>
              <button className="btn btn-keep" disabled={broadcastBusy} onClick={() => setPendingBroadcast(null)}>
                ОТМЕНА
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmReset && resetCandidate && (
        <div className="modal-backdrop" onClick={() => setConfirmReset(false)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setConfirmReset(false)}>
              <IconClose size={14} />
            </button>
            <div className="modal-head">ТОЧНО СБРОСИТЬ?</div>
            <div className="admin-reset-preview">
              <span>
                Игрок: <b>@{resetCandidate.username}</b> (ID {resetCandidate.id})
              </span>
              <span>
                Будет удалено: <b>{resetCandidate.plates}</b> номеров, <b>{resetCandidate.spins}</b> круток, вся
                прокачка и <b>{formatMoney(resetCandidate.balance)}</b> баланса
              </span>
              <span>Игрок начнёт с 50 000 ₽ и нулевым уровнем. Отменить это нельзя.</span>
            </div>
            <div className="card-actions">
              <button
                className={`btn admin-reset-btn ${resetBusy ? 'is-loading' : ''}`}
                disabled={resetBusy}
                onClick={() => void doReset()}
              >
                ДА, ОБНУЛИТЬ
              </button>
              <button className="btn btn-keep" disabled={resetBusy} onClick={() => setConfirmReset(false)}>
                ОТМЕНА
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
