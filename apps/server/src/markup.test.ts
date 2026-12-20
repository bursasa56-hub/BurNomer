import { test } from 'node:test';
import assert from 'node:assert/strict';

const { telegramMarkupToHtml } = await import('./markup.js');

test('telegram markup: basic markers become safe HTML', () => {
  assert.equal(telegramMarkupToHtml('*жирный*'), '<b>жирный</b>');
  assert.equal(telegramMarkupToHtml('**жирный**'), '<b>жирный</b>');
  assert.equal(telegramMarkupToHtml('_курсив_'), '<i>курсив</i>');
  assert.equal(telegramMarkupToHtml('__подчёркнутый__'), '<u>подчёркнутый</u>');
  assert.equal(telegramMarkupToHtml('~~зачёркнутый~~'), '<s>зачёркнутый</s>');
  assert.equal(telegramMarkupToHtml('||спойлер||'), '<tg-spoiler>спойлер</tg-spoiler>');
  assert.equal(telegramMarkupToHtml('`код`'), '<code>код</code>');
});

test('telegram markup: links convert to anchors', () => {
  assert.equal(
    telegramMarkupToHtml('[наш канал](https://t.me/BurNomerNews)'),
    '<a href="https://t.me/BurNomerNews">наш канал</a>',
  );
});

test('telegram markup: html injection is escaped before markers apply', () => {
  assert.equal(telegramMarkupToHtml('<b>не жирный</b>'), '&lt;b&gt;не жирный&lt;/b&gt;');
  const mixed = telegramMarkupToHtml('<script>*жирный*</script>');
  assert.ok(!mixed.includes('<script>'), 'script tags must be escaped');
  assert.ok(mixed.includes('<b>жирный</b>'), 'markers still work on escaped text');
});

test('telegram markup: unmatched markers stay literal, mixed text works', () => {
  assert.equal(telegramMarkupToHtml('2 * 2 = 4'), '2 * 2 = 4');
  assert.equal(telegramMarkupToHtml('обычный текст'), 'обычный текст');
  const line = telegramMarkupToHtml('*Привет*, _друг_! Зайди [сюда](https://burnomer.tw1.su/app)');
  assert.equal(
    line,
    '<b>Привет</b>, <i>друг</i>! Зайди <a href="https://burnomer.tw1.su/app">сюда</a>',
  );
});

test('telegram markup: multi-line text keeps newlines (Telegram renders them)', () => {
  const out = telegramMarkupToHtml('*Строка 1*\nСтрока 2');
  assert.equal(out, '<b>Строка 1</b>\nСтрока 2');
});
