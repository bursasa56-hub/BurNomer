import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAPTCHA_ALPHABET, CAPTCHA_LENGTH, generateCaptchaText, normalizeCaptchaAnswer } from './captcha';

test('captcha text: fixed length over the safe alphabet', () => {
  const text = generateCaptchaText();
  assert.equal(text.length, CAPTCHA_LENGTH);
  assert.equal(CAPTCHA_LENGTH, 5);
  for (const ch of text) assert.ok(CAPTCHA_ALPHABET.includes(ch), `${ch} must be in the alphabet`);
  // no confusing pairs
  assert.ok(!CAPTCHA_ALPHABET.includes('O'));
  assert.ok(!CAPTCHA_ALPHABET.includes('I'));
  assert.ok(!CAPTCHA_ALPHABET.includes('0'));
  assert.ok(!CAPTCHA_ALPHABET.includes('1'));
});

test('captcha text is deterministic with an injected rng', () => {
  assert.equal(generateCaptchaText(() => 0), 'AAAAA');
  assert.equal(generateCaptchaText(() => 0.999), '99999'.replace(/9/g, CAPTCHA_ALPHABET[CAPTCHA_ALPHABET.length - 1]));
});

test('normalizeCaptchaAnswer: trims, uppercases, drops spaces', () => {
  assert.equal(normalizeCaptchaAnswer('  a b7Kx '), 'AB7KX');
  assert.equal(normalizeCaptchaAnswer('k744k'), 'K744K');
});
