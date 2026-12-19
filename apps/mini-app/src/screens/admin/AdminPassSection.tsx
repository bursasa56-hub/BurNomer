import { useEffect, useState } from 'react';
import { SHOP_ITEMS, type AdminPassFull, type AdminPassState, type PassRewardKind, type PassTrack } from '@burnomer/shared';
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
            <select value={kind ?? ''} onChange={(e) => setKind(e.target.value === '' ? null : (e.target.value as PassRewardKind))}>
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
      currentLevel={100}
      premium
      premiumPrice={props.pass.premiumPriceStars}
      premiumOriginal={props.pass.premiumPriceStars}
      showLocks={false}
      onEditTile={props.onEditTile}
    />
  );
}

export function AdminPassSection() {
  const { refresh, setError } = useStore();
  const [state, setState] = useState<AdminPassState | null>(null);
  const [name, setName] = useState('Боевой пропуск');
  const [endsInDays, setEndsInDays] = useState(30);
  const [premiumPrice, setPremiumPrice] = useState(1000);
  const [confirmLaunch, setConfirmLaunch] = useState(false);
  const [busy, setBusy] = useState(false);

  const apply = (s: AdminPassState) => setState(s);

  useEffect(() => {
    api.adminPass().then(apply).catch((e) => setError(e instanceof Error ? e.message : 'Ошибка загрузки'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveDraft = async () => {
    setBusy(true);
    try {
      // api client has no endsInDays — convert «days from launch» to an absolute endsAt here
      const days = Math.max(1, Math.round(endsInDays) || 1);
      const s = await api.adminSavePassDraft({
        name,
        endsAt: Date.now() + days * 86_400_000,
        premiumPriceStars: premiumPrice,
      });
      haptic('success');
      apply(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка сохранения');
    } finally {
      setBusy(false);
    }
  };

  const launch = async () => {
    setBusy(true);
    try {
      const s = await api.adminLaunchPass();
      haptic('success');
      apply(s);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка запуска');
    } finally {
      setBusy(false);
      setConfirmLaunch(false);
    }
  };

  if (!state) return <div className="empty-note">Загрузка…</div>;

  return (
    <div className="admin-section pass-admin">
      <div className="screen-title">БОЕВОЙ ПРОПУСК</div>

      {state.current && (
        <>
          <div className="card">
            <div className="shop-section-title">ТЕКУЩИЙ ПАСС · до {new Date(state.current.endsAt).toLocaleDateString('ru-RU')}</div>
            <div className="discount-meta">
              Купили премиум: {state.current.premiumBuyers} · Цена: {state.current.premiumPriceStars}⭐
            </div>
          </div>
          <PassStripEditor pass={state.current} onSaved={apply} />
        </>
      )}

      {state.draft ? (
        <>
          <div className="card">
            <div className="shop-section-title">ЧЕРНОВИК СЛЕДУЮЩЕГО ПАССА</div>
            <div className="pass-edit-meta">
              <label>
                Название
                <input value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label>
                Длительность (дней от запуска)
                <input type="number" min="1" value={endsInDays} onChange={(e) => setEndsInDays(Number(e.target.value))} />
              </label>
              <label>
                Цена премиума ⭐
                <input type="number" min="1" value={premiumPrice} onChange={(e) => setPremiumPrice(Number(e.target.value))} />
              </label>
            </div>
            <button className="btn" disabled={busy} onClick={() => void saveDraft()}>
              СОХРАНИТЬ ЧЕРНОВИК
            </button>
          </div>
          <PassStripEditor pass={state.draft} onSaved={apply} />
          <button className="btn btn-primary" disabled={busy} onClick={() => setConfirmLaunch(true)}>
            ЗАПУСТИТЬ СЕЙЧАС
          </button>
        </>
      ) : (
        <div className="card">
          <div className="shop-section-title">НОВЫЙ ПАСС</div>
          <div className="pass-edit-meta">
            <label>
              Название
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              Длительность (дней от запуска)
              <input type="number" min="1" value={endsInDays} onChange={(e) => setEndsInDays(Number(e.target.value))} />
            </label>
            <label>
              Цена премиума ⭐
              <input type="number" min="1" value={premiumPrice} onChange={(e) => setPremiumPrice(Number(e.target.value))} />
            </label>
          </div>
          <button className="btn" disabled={busy} onClick={() => void saveDraft()}>
            СОЗДАТЬ ЧЕРНОВИК
          </button>
        </div>
      )}

      {confirmLaunch && (
        <AdminConfirmModal
          title="ЗАПУСК ПАССА"
          confirmLabel="ЗАПУСТИТЬ"
          danger={false}
          busy={busy}
          onConfirm={() => void launch()}
          onCancel={() => setConfirmLaunch(false)}
          lines={[
            'XP, уровень и премиум у ВСЕХ игроков сбросятся.',
            'Незабранные награды старого пасса сгорят.',
            'Всем игрокам придёт объявление в Telegram.',
          ]}
        />
      )}
    </div>
  );
}
