import { useEffect, useState } from 'react';
import { MAX_PASS_LEVEL, SHOP_ITEMS, type AdminPassFull, type AdminPassState, type PassRewardKind, type PassTrack } from '@burnomer/shared';
import { api } from '../../api';
import { useStore } from '../../state';
import { haptic } from '../../telegram';
import { PassStrip } from '../PassStrip';
import { AdminConfirmModal } from './AdminConfirmModal';

/** Reward editor for one tile: none / money / any shop item */
function RewardEditor(props: {
  passId: number;
  level: number;
  track: PassTrack;
  current: { kind: PassRewardKind; value: string } | null;
  onClose(): void;
  onSaved(s: AdminPassState): void;
}) {
  const { setError } = useStore();
  const [kind, setKind] = useState<PassRewardKind | null>(props.current?.kind ?? null);
  const [money, setMoney] = useState(props.current?.kind === 'money' ? props.current.value : '10000');
  const [itemId, setItemId] = useState(props.current?.kind === 'item' ? props.current.value : 'luck_x2');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const value = kind === null ? null : kind === 'money' ? String(Math.round(Number(money))) : itemId;
      const s = await api.adminSetPassReward(props.passId, props.level, props.track, kind, value);
      haptic('success');
      props.onSaved(s);
      props.onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка сохранения');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={props.onClose}>
      <div className="modal card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          УРОВЕНЬ {props.level} · {props.track === 'free' ? 'БЕСПЛАТНЫЙ' : 'ПЛАТНЫЙ'}
        </div>
        <div className="pass-edit-meta">
          <label>
            Тип награды
            <select
              value={kind ?? ''}
              onChange={(e) => {
                const next = e.target.value === '' ? null : (e.target.value as PassRewardKind);
                setKind(next);
                // fresh money pick: sensible default per track — premium 25k, free 10k
                if (next === 'money' && props.current?.kind !== 'money') {
                  setMoney(props.track === 'premium' ? '25000' : '10000');
                }
              }}
            >
              <option value="">— пусто —</option>
              <option value="money">Деньги ₽</option>
              <option value="item">Предмет магазина</option>
            </select>
          </label>
          {kind === 'money' && (
            <label>
              Сумма ₽
              <input type="number" min="1" value={money} onChange={(e) => setMoney(e.target.value)} />
            </label>
          )}
          {kind === 'item' && (
            <label>
              Предмет
              <select value={itemId} onChange={(e) => setItemId(e.target.value)}>
                {Object.values(SHOP_ITEMS).map((i) => (
                  <option value={i.id} key={i.id}>
                    {i.icon} {i.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={() => void save()}>
          СОХРАНИТЬ
        </button>
      </div>
    </div>
  );
}

function PassStripEditor(props: { pass: AdminPassFull; onSaved(s: AdminPassState): void }) {
  const [edit, setEdit] = useState<{ level: number; track: PassTrack } | null>(null);
  const tile = edit ? props.pass.levels.find((l) => l.level === edit.level) : null;
  const current = tile ? (edit!.track === 'free' ? tile.free : tile.premium) : null;
  return (
    <>
      <PassStripAdmin pass={props.pass} onEditTile={(level, track) => setEdit({ level, track })} />
      {edit && (
        <RewardEditor
          passId={props.pass.id}
          level={edit.level}
          track={edit.track}
          current={current}
          onClose={() => setEdit(null)}
          onSaved={props.onSaved}
        />
      )}
    </>
  );
}

/** Admin wrapper over PassStrip: all tiles unlocked, tap opens the editor */
function PassStripAdmin(props: { pass: AdminPassFull; onEditTile(level: number, track: PassTrack): void }) {
  return (
    <PassStrip
      levels={props.pass.levels}
      claimed={new Set<string>()}
      currentLevel={MAX_PASS_LEVEL}
      premium
      premiumPrice={props.pass.premiumPriceStars}
      premiumOriginal={props.pass.premiumPriceStars}
      showLocks={false}
      onEditTile={props.onEditTile}
    />
  );
}

/** Meta + strip editor + launch for ONE draft */
function DraftEditor(props: {
  draft: AdminPassFull;
  activeExists: boolean;
  onSaved(s: AdminPassState): void;
  onRequestLaunch(draft: AdminPassFull): void;
  onDuplicate(sourceId: number): void;
  busy: boolean;
}) {
  const { setError } = useStore();
  const [name, setName] = useState(props.draft.name);
  const [days, setDays] = useState(30);
  const [price, setPrice] = useState(props.draft.premiumPriceStars);
  const [saveBusy, setSaveBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const filled = props.draft.levels.filter((l) => l.free || l.premium).length;

  const save = async () => {
    setSaveBusy(true);
    try {
      const d = Math.max(1, Math.round(days) || 1);
      const s = await api.adminSavePassDraft({
        draftId: props.draft.id,
        name,
        endsAt: Date.now() + d * 86_400_000,
        premiumPriceStars: price,
      });
      haptic('success');
      props.onSaved(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка сохранения');
    } finally {
      setSaveBusy(false);
    }
  };

  const remove = async () => {
    setDeleteBusy(true);
    try {
      const s = await api.adminDeletePassDraft(props.draft.id);
      haptic('success');
      props.onSaved(s);
      setConfirmDelete(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка удаления');
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="card">
      <div className="shop-section-title">ЧЕРНОВИК «{props.draft.name}»</div>
      <div className="discount-meta">
        Наград проставлено: {filled} / {MAX_PASS_LEVEL * 2} · Конец: {new Date(props.draft.endsAt).toLocaleDateString('ru-RU')}
      </div>
      <div className="pass-edit-meta">
        <label>
          Название
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Длительность (дней от сохранения)
          <input type="number" min="1" value={days} onChange={(e) => setDays(Number(e.target.value))} />
        </label>
        <label>
          Цена премиума ⭐
          <input type="number" min="1" value={price} onChange={(e) => setPrice(Number(e.target.value))} />
        </label>
      </div>
      <button className="btn" disabled={saveBusy} onClick={() => void save()}>
        СОХРАНИТЬ
      </button>
      <button className="btn" disabled={props.busy} onClick={() => props.onDuplicate(props.draft.id)}>
        ⧉ ДУБЛИРОВАТЬ
      </button>
      <button className="btn" disabled={deleteBusy} onClick={() => setConfirmDelete(true)}>
        🗑 УДАЛИТЬ ЧЕРНОВИК
      </button>
      <PassStripEditor pass={props.draft} onSaved={props.onSaved} />
      {/* launch sits at the very bottom, far from the strip editor — no accidental taps */}
      <button
        className="btn btn-primary pass-launch-btn"
        disabled={props.busy || props.activeExists}
        onClick={() => props.onRequestLaunch(props.draft)}
      >
        ЗАПУСТИТЬ
      </button>
      {props.activeExists && <div className="discount-meta">Идёт другой пасс — сначала заверши его</div>}
      {confirmDelete && (
        <AdminConfirmModal
          title="УДАЛИТЬ ЧЕРНОВИК?"
          confirmLabel="УДАЛИТЬ"
          danger={true}
          busy={deleteBusy}
          onConfirm={() => void remove()}
          onCancel={() => setConfirmDelete(false)}
          lines={[
            <>Черновик: <b>{props.draft.name}</b></>,
            `Проставленные награды: ${filled} / ${MAX_PASS_LEVEL * 2}`,
            'Черновик и все его награды будут удалены навсегда.',
          ]}
        />
      )}
    </div>
  );
}

export function AdminPassSection() {
  const { refresh, setError } = useStore();
  const [state, setState] = useState<AdminPassState | null>(null);
  const [name, setName] = useState('BurPass');
  const [endsInDays, setEndsInDays] = useState(30);
  const [premiumPrice, setPremiumPrice] = useState(1000);
  const [busy, setBusy] = useState(false);
  const [confirmFinish, setConfirmFinish] = useState(false);
  /** Two-step launch confirmation: step 1 warns, step 2 re-confirms */
  const [launchStep, setLaunchStep] = useState<{ draft: AdminPassFull; step: 1 | 2 } | null>(null);

  const apply = (s: AdminPassState) => setState(s);

  const duplicate = async (sourceId: number) => {
    if (busy) return;
    setBusy(true);
    try {
      const s = await api.adminDuplicatePass(sourceId);
      haptic('success');
      apply(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка дублирования');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    api.adminPass().then(apply).catch((e) => setError(e instanceof Error ? e.message : 'Ошибка загрузки'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const createDraft = async () => {
    setBusy(true);
    try {
      const days = Math.max(1, Math.round(endsInDays) || 1);
      const s = await api.adminSavePassDraft({
        name,
        endsAt: Date.now() + days * 86_400_000,
        premiumPriceStars: premiumPrice,
      });
      haptic('success');
      apply(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка создания');
    } finally {
      setBusy(false);
    }
  };

  const launch = async (draftId: number) => {
    setBusy(true);
    try {
      const s = await api.adminLaunchPass(draftId);
      haptic('success');
      apply(s);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка запуска');
    } finally {
      setBusy(false);
      setLaunchStep(null);
    }
  };

  const finish = async () => {
    setBusy(true);
    try {
      const s = await api.adminFinishPass();
      haptic('success');
      apply(s);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка завершения');
    } finally {
      setBusy(false);
      setConfirmFinish(false);
    }
  };

  const filledCount = (pass: AdminPassFull) => pass.levels.filter((l) => l.free || l.premium).length;

  if (!state) return <div className="empty-note">Загрузка…</div>;

  const daysLeft = (endsAt: number) => Math.max(0, Math.ceil((endsAt - Date.now()) / 86_400_000));
  const activeExists = state.current !== null;
  const currentId = state.current?.id;

  return (
    <div className="admin-section pass-admin">
      <div className="screen-title">BURPASS · УПРАВЛЕНИЕ</div>

      {state.current && (
        <>
          <div className="card">
            <div className="shop-section-title">
              ТЕКУЩИЙ ПАСС · «{state.current.name}»
            </div>
            <div className="discount-meta">
              До конца: {daysLeft(state.current.endsAt)} дн. ({new Date(state.current.endsAt).toLocaleDateString('ru-RU')})
              <br />
              Премиум купили: {state.current.premiumBuyers} · Цена: {state.current.premiumPriceStars}⭐
              <br />
              Наград проставлено: {filledCount(state.current)} / {MAX_PASS_LEVEL * 2}
            </div>
          </div>
          <PassStripEditor pass={state.current} onSaved={apply} />
          <button className="btn" disabled={busy || !currentId} onClick={() => currentId && void duplicate(currentId)}>
            ⧉ ДУБЛИРОВАТЬ В ЧЕРНОВИК
          </button>
          <button className="btn" disabled={busy} onClick={() => setConfirmFinish(true)}>
            ЗАВЕРШИТЬ ПАСС ДОСРОЧНО
          </button>
        </>
      )}

      <div className="card">
        <div className="shop-section-title">НОВЫЙ ЧЕРНОВИК</div>
        <div className="pass-edit-meta">
          <label>
            Название
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Длительность (дней от создания)
            <input type="number" min="1" value={endsInDays} onChange={(e) => setEndsInDays(Number(e.target.value))} />
          </label>
          <label>
            Цена премиума ⭐
            <input type="number" min="1" value={premiumPrice} onChange={(e) => setPremiumPrice(Number(e.target.value))} />
          </label>
        </div>
        <button className="btn" disabled={busy} onClick={() => void createDraft()}>
          СОЗДАТЬ ЧЕРНОВИК
        </button>
        <div className="discount-meta">Черновик не виден игрокам, пока ты его не запустишь</div>
      </div>

      {state.drafts.length > 0 && (
        <div className="shop-section-title">ЧЕРНОВИКИ ({state.drafts.length})</div>
      )}
      {state.drafts.map((draft) => (
        <DraftEditor
          key={draft.id}
          draft={draft}
          activeExists={activeExists}
          onSaved={apply}
          onRequestLaunch={(d) => setLaunchStep({ draft: d, step: 1 })}
          onDuplicate={(id) => void duplicate(id)}
          busy={busy}
        />
      ))}

      {launchStep?.step === 1 && (
        <AdminConfirmModal
          title="ЗАПУСК ПАССА"
          confirmLabel="ДАЛЕЕ"
          danger={false}
          busy={busy}
          onConfirm={() => setLaunchStep({ draft: launchStep.draft, step: 2 })}
          onCancel={() => setLaunchStep(null)}
          lines={[
            <>Пасс: <b>{launchStep.draft.name}</b></>,
            'XP, уровень и премиум у ВСЕХ игроков сбросятся.',
            'Незабранные награды старого пасса сгорят.',
            'Всем игрокам придёт объявление в Telegram.',
          ]}
        />
      )}

      {launchStep?.step === 2 && (
        <AdminConfirmModal
          title="ПОДТВЕРДИ ЕЩЁ РАЗ"
          confirmLabel="ДА, ЗАПУСКАТЬ"
          danger={true}
          busy={busy}
          onConfirm={() => void launch(launchStep.draft.id)}
          onCancel={() => setLaunchStep(null)}
          lines={[
            <>Пасс: <b>{launchStep.draft.name}</b></>,
            'Последнее подтверждение — после запуска отменить нельзя.',
          ]}
        />
      )}

      {confirmFinish && (
        <AdminConfirmModal
          title="ДОСРОЧНОЕ ЗАВЕРШЕНИЕ"
          confirmLabel="ЗАВЕРШИТЬ"
          danger={true}
          busy={busy}
          onConfirm={() => void finish()}
          onCancel={() => setConfirmFinish(false)}
          lines={[
            `Пасс «${state?.current?.name ?? ''}» прекратит действие сразу.`,
            'Задания перестанут давать XP.',
            'Незабранные награды сгорят, XP у игроков заморозится.',
          ]}
        />
      )}
    </div>
  );
}
