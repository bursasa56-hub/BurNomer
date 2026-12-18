/** Admin discounts: one active discount per target (item:<id> | wheel | pass).
 *  endsAt NULL = until the admin cancels it. Prices recompute at invoice
 *  creation time — the server is the source of truth */
import { DISCOUNT_TARGET_OPTIONS, type AdminDiscountInfo, type DiscountInfo, type DiscountTarget } from '@burnomer/shared';
import { db } from './db/index.js';

function isValidTarget(t: string): boolean {
  return DISCOUNT_TARGET_OPTIONS.some((o) => o.target === t);
}

export function activeDiscounts(now = Date.now()): DiscountInfo[] {
  const rows = db.prepare('SELECT target, percent, ends_at FROM discounts').all() as Array<{
    target: string;
    percent: number;
    ends_at: number | null;
  }>;
  return rows
    .filter((r) => isValidTarget(r.target) && (r.ends_at === null || r.ends_at > now))
    .map((r) => ({ target: r.target as DiscountTarget, percent: r.percent, endsAt: r.ends_at }));
}

export function discountPercentFor(target: DiscountTarget, now = Date.now()): number {
  const row = db.prepare('SELECT percent, ends_at FROM discounts WHERE target = ?').get(target) as
    | { percent: number; ends_at: number | null }
    | undefined;
  if (!row) return 0;
  if (row.ends_at !== null && row.ends_at <= now) return 0;
  return row.percent;
}

export function listAdminDiscounts(now = Date.now()): AdminDiscountInfo[] {
  const rows = db.prepare('SELECT id, target, percent, ends_at FROM discounts ORDER BY created_at DESC').all() as Array<{
    id: number;
    target: string;
    percent: number;
    ends_at: number | null;
  }>;
  return rows
    .filter((r) => isValidTarget(r.target))
    .map((r) => ({ id: r.id, target: r.target as DiscountTarget, percent: r.percent, endsAt: r.ends_at }))
    .filter((d) => d.endsAt === null || d.endsAt > now);
}

export function upsertDiscount(
  target: DiscountTarget,
  percent: number,
  endsAt: number | null,
): { ok: true } | { ok: false; error: string } {
  if (!isValidTarget(target)) return { ok: false, error: 'Неизвестная цель скидки' };
  const p = Math.round(percent);
  if (!Number.isFinite(p) || p < 1 || p > 99) return { ok: false, error: 'Скидка 1..99%' };
  // store a finite endsAt as-is: an already-expired one must stay expired,
  // the read paths filter it out (coercing it to null would make it endless)
  const till = endsAt !== null && Number.isFinite(endsAt) ? Math.round(endsAt) : null;
  db.prepare(
    `INSERT INTO discounts (target, percent, ends_at, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(target) DO UPDATE SET percent = excluded.percent, ends_at = excluded.ends_at`,
  ).run(target, p, till, Date.now());
  return { ok: true };
}

export function deleteDiscount(id: number): { ok: true } | { ok: false; error: string } {
  const res = db.prepare('DELETE FROM discounts WHERE id = ?').run(id);
  if (res.changes === 0) return { ok: false, error: 'Скидка не найдена' };
  return { ok: true };
}
