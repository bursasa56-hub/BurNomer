import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { UserRow } from './db/index.js';

// Whole file runs on an in-memory DB: must be set before the db module loads
process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const {
  decodePhotoUpload,
  getSupportPhoto,
  getSupportThread,
  listSupportThreads,
  markSupportRead,
  replySupport,
  sendSupportMessage,
} = await import('./support.js');

let tgId = 11000;
const now = Date.now();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function newUser(): UserRow {
  tgId += 1;
  const id = Number(
    db
      .prepare('INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, NULL, 50000, ?, ?)')
      .run(tgId, now, now).lastInsertRowid,
  );
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
}

function unreadForPlayer(userId: number): number {
  return (
    db
      .prepare("SELECT COUNT(*) AS c FROM support_messages WHERE user_id = ? AND sender = 'admin' AND read_by_player = 0")
      .get(userId) as { c: number }
  ).c;
}

test('a message needs text or a photo; text is capped at 2000 characters', () => {
  const user = newUser();
  assert.equal(sendSupportMessage(user, '   ', null).ok, false);
  assert.equal(sendSupportMessage(user, 'x'.repeat(2001), null).ok, false);

  const ok = sendSupportMessage(user, '  Не крутится генератор  ', Buffer.from('jpeg-bytes'));
  assert.equal(ok.ok, true);
  if (!ok.ok) return;
  assert.equal(ok.message.sender, 'player');
  assert.equal(ok.message.text, 'Не крутится генератор');
  assert.equal(ok.message.hasPhoto, true);
});

test('photos: stored byte-identical, capped at 3 MB, optional', () => {
  const user = newUser();
  const tooBig = sendSupportMessage(user, 'скрин', Buffer.alloc(3 * 1024 * 1024 + 1, 1));
  assert.equal(tooBig.ok, false);

  const bytes = Buffer.from('fake-jpeg-payload');
  const photoOnly = sendSupportMessage(user, '', bytes);
  assert.equal(photoOnly.ok, true);
  if (!photoOnly.ok) return;
  assert.equal(photoOnly.message.text, null);
  const stored = getSupportPhoto(photoOnly.message.id);
  assert.ok(stored);
  assert.equal(stored?.userId, user.id);
  assert.deepEqual(stored?.data, bytes);

  const textOnly = sendSupportMessage(user, 'только текст', null);
  // the previous photo-only message was sent a moment ago → throttled
  assert.equal(textOnly.ok, false);
});

test('conversation: order, per-side read marks, spam throttle, reply', async () => {
  const user = newUser();
  assert.equal(sendSupportMessage(user, 'Первое').ok, true);
  // a second message within 2 seconds is spam
  const throttled = sendSupportMessage(user, 'Второе слишком быстро');
  assert.equal(throttled.ok, false);

  await sleep(2100);
  const second = sendSupportMessage(user, 'Второе');
  assert.equal(second.ok, true);

  assert.equal(replySupport(999_999, 'кому?').ok, false, 'no such player');
  const reply = replySupport(user.id, 'Ответ поддержки');
  assert.equal(reply.ok, true);
  if (!reply.ok) return;
  assert.equal(reply.message.sender, 'admin');

  const thread = getSupportThread(user.id);
  assert.deepEqual(
    thread.map((m) => [m.sender, m.text]),
    [
      ['player', 'Первое'],
      ['player', 'Второе'],
      ['admin', 'Ответ поддержки'],
    ],
  );
  assert.ok(thread[2]!.createdAt >= thread[0]!.createdAt);

  // admin inbox: both player messages are unread, the newest message is the reply
  const inbox = listSupportThreads();
  const entry = inbox.threads.find((t) => t.userId === user.id);
  assert.equal(entry?.unread, 2);
  assert.equal(entry?.last.sender, 'admin');
  assert.equal(inbox.unread >= 2, true);
  markSupportRead(user.id, 'admin');
  assert.equal(listSupportThreads().threads.find((t) => t.userId === user.id)?.unread, 0);

  // the player has not opened the reply yet
  assert.equal(unreadForPlayer(user.id), 1);
  markSupportRead(user.id, 'player');
  assert.equal(unreadForPlayer(user.id), 0);
});

test('decodePhotoUpload: JPEG data URL / base64 accepted; junk, non-JPEG and oversized rejected', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x10, 0x00, 0x7f]);
  assert.deepEqual(decodePhotoUpload(`data:image/jpeg;base64,${jpeg.toString('base64')}`), { ok: true, data: jpeg });
  assert.deepEqual(decodePhotoUpload(jpeg.toString('base64')), { ok: true, data: jpeg });
  // no photo at all is fine
  assert.deepEqual(decodePhotoUpload(''), { ok: true, data: null });
  assert.deepEqual(decodePhotoUpload(undefined), { ok: true, data: null });
  assert.deepEqual(decodePhotoUpload(42), { ok: true, data: null });
  // not base64
  assert.equal(decodePhotoUpload('not base64!!').ok, false);
  // bytes that are not a JPEG (e.g. a script disguised as a photo) are refused
  const script = Buffer.from('<svg onload=alert(1)>');
  assert.equal(decodePhotoUpload(script.toString('base64')).ok, false);
  // way over the 3 MB raw limit
  assert.equal(decodePhotoUpload('A'.repeat(4_500_001)).ok, false);
});

test('a player can send at most 30 tickets a day; older tickets do not count', () => {
  const ins = db.prepare("INSERT INTO support_messages (user_id, sender, text, created_at) VALUES (?, 'player', 'x', ?)");
  const chatty = newUser();
  for (let i = 0; i < 30; i++) ins.run(chatty.id, Date.now());
  const refused = sendSupportMessage(chatty, 'ещё одно');
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.match(refused.error, /лимит/i);

  const yesterday = newUser();
  for (let i = 0; i < 30; i++) ins.run(yesterday.id, Date.now() - 25 * 3_600_000);
  assert.equal(sendSupportMessage(yesterday, 'привет').ok, true);
});
