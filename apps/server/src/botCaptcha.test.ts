import { test } from 'node:test';
import assert from 'node:assert/strict';

const {
  issueBotCaptcha,
  checkBotCaptcha,
  hasPendingBotCaptcha,
  resetBotCaptchas,
  BOT_CAPTCHA_TTL_MS,
  BOT_CAPTCHA_MAX_ATTEMPTS,
} = await import('./botCaptcha.js');

test('bot captcha: issued once, solved by the right answer, then forgotten', () => {
  resetBotCaptchas();
  // deterministic task: 20 + 30 = 50
  const text = issueBotCaptcha(1, 1000, () => 0);
  assert.match(text, /\d+ [+] \d+/);
  assert.equal(hasPendingBotCaptcha(1, 1000), true);
  // wrong answer does not solve
  const wrong = checkBotCaptcha(1, '999', 2000);
  assert.equal(wrong.status, 'wrong');
  assert.equal(hasPendingBotCaptcha(1, 2000), true);
  // the right answer solves and clears the gate
  const m = text.match(/(\d+) [+] (\d+)/)!;
  const answer = String(Number(m[1]) + Number(m[2]));
  assert.equal(checkBotCaptcha(1, answer, 3000).status, 'solved');
  assert.equal(hasPendingBotCaptcha(1, 3000), false);
});

test('bot captcha: TTL expiry and answer parsing', () => {
  resetBotCaptchas();
  const text = issueBotCaptcha(2, 1000, () => 0);
  const m = text.match(/(\d+) ([+−]) (\d+)/)!;
  const answer = m[2] === '+' ? Number(m[1]) + Number(m[3]) : Number(m[1]) - Number(m[3]);
  // whitespace-tolerant parsing
  assert.equal(checkBotCaptcha(2, ` ${answer} `, 2000).status, 'solved');

  // expiry: after the TTL a new captcha is required
  issueBotCaptcha(2, 1000);
  assert.equal(hasPendingBotCaptcha(2, 1000 + BOT_CAPTCHA_TTL_MS + 1), false);
  assert.equal(checkBotCaptcha(2, '1', 1000 + BOT_CAPTCHA_TTL_MS + 2).status, 'expired');
});

test('bot captcha: wrong answers are limited, then a new task is issued', () => {
  resetBotCaptchas();
  issueBotCaptcha(3, 1000, () => 0);
  // burn all attempts: the last response carries a fresh task text
  let last = checkBotCaptcha(3, '0', 2000);
  let guard = 0;
  while (last.status === 'wrong' && (last.attemptsLeft ?? 0) > 0 && guard++ < 5) {
    last = checkBotCaptcha(3, '0', 3000 + guard * 1000);
  }
  assert.equal(last.status, 'wrong');
  assert.ok(last.taskText && /\d+/.test(last.taskText), 'a new task text is provided');
  assert.equal(last.attemptsLeft, 0);
  // the counter restarted with the new task
  const retry = checkBotCaptcha(3, '1', 5000);
  assert.equal(retry.status, 'wrong');
  assert.equal(retry.attemptsLeft, BOT_CAPTCHA_MAX_ATTEMPTS - 1, 'the counter restarted with the new task');
});
