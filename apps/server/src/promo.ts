import { randomBytes } from 'node:crypto';
import {
  SHOP_ITEMS,
  formatMoney,
  type AdminPromoCreateInput,
  type AdminStats,
  type BroadcastTemplateInfo,
  type PromoCodeInfo,
  type PromoKind,
  type ShopItemId,
} from '@burnomer/shared';
import { db, type BroadcastTemplateRow, type PromoRow, type UserRow } from './db/index.js';
import { grantItem } from './game.js';
import { avgSessionSeconds, countOnline, sessionsCount } from './presence.js';
import { getActivePass, grantPremium } from './pass.js';

/** No visually confusing chars (0/O, 1/I) in generated codes */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateCode(): string {
  const bytes = randomBytes(8);
  let code = '';
  for (let i = 0; i < 8; i++) code += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  return code;
}

function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

function promoToInfo(row: PromoRow, uses: number): PromoCodeInfo {
  return {
    id: row.id,
    code: row.code,
    kind: row.kind as PromoKind,
    itemId: (row.item_id as PromoCodeInfo['itemId']) ?? null,
    amount: row.amount,
    maxUses: row.max_uses,
    uses,
    createdAt: row.created_at,
  };
}

export function createPromo(
  adminId: number,
  input: AdminPromoCreateInput,
): { ok: true; promo: PromoCodeInfo } | { ok: false; error: string } {
  const kind = input.kind;
  if (kind !== 'money' && kind !== 'item' && kind !== 'pass') return { ok: false, error: 'Неверный тип промокода' };

  let amount = Math.round(Number(input.amount ?? 1));
  let itemId: string | null = null;
  if (kind === 'money') {
    if (!Number.isFinite(amount) || amount < 1 || amount > 1_000_000_000) {
      return { ok: false, error: 'Сумма от 1 ₽' };
    }
  } else if (kind === 'pass') {
    // платный пропуск активного пасса — количество не используется
    itemId = null;
    amount = 1;
  } else {
    itemId = input.itemId ?? null;
    if (!itemId || !SHOP_ITEMS[itemId as ShopItemId]) return { ok: false, error: 'Предмет не найден' };
    if (!Number.isFinite(amount) || amount < 1) amount = 1;
    amount = Math.min(amount, 100);
  }

  const maxUses = Math.min(Math.max(1, Math.round(Number(input.maxUses ?? 1))), 10_000);
  const code = input.code ? normalizeCode(input.code) : generateCode();
  if (!/^[A-Z0-9]{3,24}$/.test(code)) {
    return { ok: false, error: 'Код: 3–24 символа, только латиница и цифры' };
  }
  const exists = db.prepare('SELECT 1 FROM promo_codes WHERE code = ?').get(code);
  if (exists) return { ok: false, error: 'Такой промокод уже существует' };

  const info = db
    .prepare(
      'INSERT INTO promo_codes (code, kind, item_id, amount, max_uses, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(code, kind, itemId, amount, maxUses, adminId, Date.now());
  const row = db.prepare('SELECT * FROM promo_codes WHERE id = ?').get(info.lastInsertRowid) as PromoRow;
  return { ok: true, promo: promoToInfo(row, 0) };
}

export function listPromos(): PromoCodeInfo[] {
  const rows = db
    .prepare(
      `SELECT p.*, (SELECT COUNT(*) FROM promo_redeems r WHERE r.code_id = p.id) AS uses
       FROM promo_codes p ORDER BY p.created_at DESC, p.id DESC LIMIT 200`,
    )
    .all() as Array<PromoRow & { uses: number }>;
  return rows.map((r) => promoToInfo(r, r.uses));
}

export function deletePromo(id: number): { ok: true } | { ok: false; error: string } {
  const res = db.prepare('DELETE FROM promo_codes WHERE id = ?').run(id);
  if (res.changes === 0) return { ok: false, error: 'Промокод не найден' };
  // redemption history cascades away (promo_redeems.code_id ON DELETE CASCADE)
  return { ok: true };
}

export function redeemPromo(
  user: UserRow,
  rawCode: string,
): { ok: true; message: string; balance: number } | { ok: false; error: string } {
  const code = normalizeCode(rawCode);
  if (!code) return { ok: false, error: 'Введите промокод' };
  const promo = db.prepare('SELECT * FROM promo_codes WHERE code = ?').get(code) as PromoRow | undefined;
  if (!promo) return { ok: false, error: 'Промокод не найден' };
  const now = Date.now();

  const tx = db.transaction((): { ok: true; message: string } | { ok: false; error: string } => {
    // pass promos validate BEFORE consuming an activation: a failed check
    // must not burn one of the code's uses
    let activePassId: number | null = null;
    let activePassName = '';
    if (promo.kind === 'pass') {
      const pass = getActivePass();
      if (!pass) return { ok: false, error: 'Пасс сейчас не активен — промокод нельзя использовать' };
      if (user.pass_premium_pass_id === pass.id) return { ok: false, error: 'У тебя уже есть платный пропуск на этот пасс' };
      activePassId = pass.id;
      activePassName = pass.name;
    }
    const used = (db.prepare('SELECT COUNT(*) AS c FROM promo_redeems WHERE code_id = ?').get(promo.id) as { c: number }).c;
    if (used >= promo.max_uses) return { ok: false, error: 'Лимит активаций промокода исчерпан' };
    const mine = db.prepare('SELECT 1 FROM promo_redeems WHERE code_id = ? AND user_id = ?').get(promo.id, user.id);
    if (mine) return { ok: false, error: 'Вы уже активировали этот промокод' };
    db.prepare('INSERT INTO promo_redeems (code_id, user_id, redeemed_at) VALUES (?, ?, ?)').run(
      promo.id,
      user.id,
      now,
    );
    let message: string;
    if (promo.kind === 'money') {
      db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(promo.amount, user.id);
      message = `Промокод активирован: +${formatMoney(promo.amount)}`;
    } else if (promo.kind === 'pass') {
      grantPremium(user.id, activePassId!);
      message = `🎫 Промокод активирован: платный пропуск «${activePassName}»! Премиум-награды уже пройденных уровней ждут в пассе`;
    } else if (promo.kind === 'wheel') {
      // legacy: выданные ранее коды на прокрутки колеса ещё активируются
      const spins = Math.max(1, Math.min(100, promo.amount));
      // выдаём предметом-активацией: появляется в «Мои баффы» инвентаря,
      // активация каждой штуки даёт бесплатную прокрутку колеса
      grantItem(user.id, 'wheel_spin', spins);
      message =
        spins === 1
          ? 'Промокод активирован: «Прокрутка колеса» — активируй в инвентаре и крути в магазине 🎰'
          : `Промокод активирован: «Прокрутка колеса» ×${spins} — активируй в инвентаре и крути в магазине 🎰`;
    } else {
      const item = SHOP_ITEMS[promo.item_id as keyof typeof SHOP_ITEMS];
      if (!item) return { ok: false, error: 'Предмет промокода больше не существует' };
      grantItem(user.id, item.id, promo.amount);
      message = `Промокод активирован: «${item.name}»${promo.amount > 1 ? ` ×${promo.amount}` : ''} — активируйте в инвентаре магазина`;
    }
    return { ok: true, message };
  });
  const res = tx();
  if (!res.ok) return res;
  const fresh = db.prepare('SELECT balance FROM users WHERE id = ?').get(user.id) as { balance: number };
  user.balance = fresh.balance;
  return { ok: true, message: res.message, balance: fresh.balance };
}

export function adminStats(): AdminStats {
  const dayAgo = Date.now() - 24 * 3_600_000;
  const count = (sql: string, ...params: unknown[]): number =>
    (db.prepare(sql).get(...params) as { c: number }).c;
  return {
    users: count('SELECT COUNT(*) AS c FROM users'),
    online: countOnline(),
    newUsers24h: count('SELECT COUNT(*) AS c FROM users WHERE created_at > ?', dayAgo),
    spins: count('SELECT COUNT(*) AS c FROM spins'),
    spins24h: count('SELECT COUNT(*) AS c FROM spins WHERE created_at > ?', dayAgo),
    plates: count('SELECT COUNT(*) AS c FROM plates'),
    activeListings: count("SELECT COUNT(*) AS c FROM market_listings WHERE status = 'active'"),
    marketSales: count("SELECT COUNT(*) AS c FROM market_listings WHERE status = 'sold'"),
    totalSold: (db.prepare('SELECT COALESCE(SUM(total_sold), 0) AS c FROM users').get() as { c: number }).c,
    avgSessionSeconds: avgSessionSeconds(),
    sessionsCount: sessionsCount(),
  };
}

// ---------- Broadcast templates ----------

export function listTemplates(): BroadcastTemplateInfo[] {
  const rows = db
    .prepare('SELECT * FROM broadcast_templates ORDER BY created_at DESC, id DESC LIMIT 100')
    .all() as BroadcastTemplateRow[];
  return rows.map((r) => ({
    id: r.id,
    text: r.text,
    attachButton: r.attach_button === 1,
    createdAt: r.created_at,
  }));
}

export function createTemplate(text: string, attachButton: boolean): { ok: true; template: BroadcastTemplateInfo } | { ok: false; error: string } {
  const t = text.trim();
  if (t.length < 1 || t.length > 3500) return { ok: false, error: 'Текст от 1 до 3500 символов' };
  const info = db
    .prepare('INSERT INTO broadcast_templates (text, attach_button, created_at) VALUES (?, ?, ?)')
    .run(t, attachButton ? 1 : 0, Date.now());
  const row = db.prepare('SELECT * FROM broadcast_templates WHERE id = ?').get(info.lastInsertRowid) as BroadcastTemplateRow;
  return {
    ok: true,
    template: { id: row.id, text: row.text, attachButton: row.attach_button === 1, createdAt: row.created_at },
  };
}

export function deleteTemplate(id: number): { ok: true } | { ok: false; error: string } {
  const res = db.prepare('DELETE FROM broadcast_templates WHERE id = ?').run(id);
  if (res.changes === 0) return { ok: false, error: 'Шаблон не найден' };
  return { ok: true };
}
