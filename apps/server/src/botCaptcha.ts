/** Bot-chat captcha for friends arriving via a referral link: they must solve
 *  a simple math task before they can use the bot (anti fake-invite spam) */
export const BOT_CAPTCHA_TTL_MS = 10 * 60_000;
export const BOT_CAPTCHA_MAX_ATTEMPTS = 3;

interface PendingCaptcha {
  answer: number;
  text: string;
  issuedAt: number;
  attempts: number;
}

const pending = new Map<number, PendingCaptcha>();

function makeTask(rng: () => number = Math.random): { text: string; answer: number } {
  const a = 12 + Math.floor(rng() * 38);
  const b = 12 + Math.floor(rng() * 38);
  if (rng() < 0.5) return { text: `${a} + ${b}`, answer: a + b };
  const [big, small] = a >= b ? [a, b] : [b, a];
  return { text: `${big} − ${small}`, answer: big - small };
}

/** Issue (or re-issue) a captcha for this user; returns the question text */
export function issueBotCaptcha(tgId: number, now: number = Date.now(), rng: () => number = Math.random): string {
  const task = makeTask(rng);
  pending.set(tgId, { answer: task.answer, text: task.text, issuedAt: now, attempts: 0 });
  return task.text;
}

export function hasPendingBotCaptcha(tgId: number, now: number = Date.now()): boolean {
  const captcha = pending.get(tgId);
  if (!captcha) return false;
  if (now - captcha.issuedAt > BOT_CAPTCHA_TTL_MS) {
    pending.delete(tgId);
    return false;
  }
  return true;
}

/** The current task text (for re-prompting); null when nothing is pending */
export function pendingTaskText(tgId: number, now: number = Date.now()): string | null {
  const captcha = pending.get(tgId);
  if (!captcha || now - captcha.issuedAt > BOT_CAPTCHA_TTL_MS) {
    if (captcha) pending.delete(tgId);
    return null;
  }
  return captcha.text;
}

export interface BotCaptchaCheck {
  status: 'solved' | 'wrong' | 'expired';
  /** wrong → how many attempts remain before a new task is issued */
  attemptsLeft?: number;
  taskText?: string;
}

/** Check the user's reply against the pending captcha */
export function checkBotCaptcha(tgId: number, input: string, now: number = Date.now()): BotCaptchaCheck {
  const captcha = pending.get(tgId);
  if (!captcha || now - captcha.issuedAt > BOT_CAPTCHA_TTL_MS) {
    pending.delete(tgId);
    return { status: 'expired' };
  }
  const parsed = Number(input.trim().replace(/\s/g, ''));
  if (Number.isFinite(parsed) && parsed === captcha.answer) {
    pending.delete(tgId);
    return { status: 'solved' };
  }
  captcha.attempts++;
  if (captcha.attempts >= BOT_CAPTCHA_MAX_ATTEMPTS) {
    const task = makeTask();
    pending.set(tgId, { answer: task.answer, text: task.text, issuedAt: now, attempts: 0 });
    return { status: 'wrong', attemptsLeft: 0, taskText: task.text };
  }
  return { status: 'wrong', attemptsLeft: BOT_CAPTCHA_MAX_ATTEMPTS - captcha.attempts };
}

/** Test hook: forget all state */
export function resetBotCaptchas(): void {
  pending.clear();
}
