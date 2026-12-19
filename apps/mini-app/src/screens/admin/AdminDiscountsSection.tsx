import { useEffect, useState } from 'react';
import { DISCOUNT_TARGET_OPTIONS, type AdminDiscountInfo } from '@burnomer/shared';
import { api } from '../../api';
import { useStore } from '../../state';
import { haptic } from '../../telegram';

function labelOf(target: string): string {
  return DISCOUNT_TARGET_OPTIONS.find((o) => o.target === target)?.label ?? target;
}

export function AdminDiscountsSection() {
  const { setError } = useStore();
  const [rows, setRows] = useState<AdminDiscountInfo[]>([]);
  const [target, setTarget] = useState<string>(DISCOUNT_TARGET_OPTIONS[0]!.target);
  const [percent, setPercent] = useState(50);
  const [forever, setForever] = useState(true);
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    api.adminDiscounts().then((r) => setRows(r.discounts)).catch(() => {});
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const create = async () => {
    setBusy(true);
    try {
      const endsAt = forever ? null : Date.now() + hours * 3_600_000;
      const r = await api.adminUpsertDiscount(target, percent, endsAt);
      haptic('success');
      setRows(r.discounts);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка сохранения');
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (id: number) => {
    try {
      const r = await api.adminDeleteDiscount(id);
      setRows(r.discounts);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка отмены');
    }
  };

  return (
    <div className="admin-section discounts-admin">
      <div className="screen-title">СКИДКИ</div>
      <div className="screen-sub">Одна скидка на товар: новая заменяет старую. Старая цена зачёркивается у игроков.</div>

      <div className="card">
        <div className="shop-section-title">НОВАЯ СКИДКА</div>
        <div className="pass-edit-meta">
          <label>
            Товар
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              {DISCOUNT_TARGET_OPTIONS.map((o) => (
                <option value={o.target} key={o.target}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Скидка % (1..99)
            <input type="number" min="1" max="99" value={percent} onChange={(e) => setPercent(Number(e.target.value))} />
          </label>
          <label>
            <span>
              <input type="checkbox" checked={forever} onChange={(e) => setForever(e.target.checked)} /> Бессрочно (пока не отменю)
            </span>
          </label>
          {!forever && (
            <label>
              Длительность, часов
              <input type="number" min="1" value={hours} onChange={(e) => setHours(Number(e.target.value))} />
            </label>
          )}
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={() => void create()}>
          ПОСТАВИТЬ СКИДКУ
        </button>
      </div>

      <div className="shop-section-title">АКТИВНЫЕ</div>
      {rows.length === 0 && <div className="empty-note">Скидок нет</div>}
      {rows.map((d) => (
        <div className="discount-row" key={d.id}>
          <div>
            <div className="discount-target">{labelOf(d.target)}</div>
            <div className="discount-meta">
              −{d.percent}% · {d.endsAt === null ? 'бессрочно' : `ещё ${Math.max(0, Math.ceil((d.endsAt - now) / 3_600_000))} ч`}
            </div>
          </div>
          <button className="btn" onClick={() => void cancel(d.id)}>
            ОТМЕНИТЬ
          </button>
        </div>
      ))}
    </div>
  );
}
