import { test } from 'node:test';
import assert from 'node:assert/strict';

// Whole file runs on an in-memory DB: must be set before the db module loads
process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const { consumeBroadcastMedia, decodeBroadcastMedia, saveBroadcastMedia } = await import('./broadcast.js');
const { broadcastMedia, setNotifyBot } = await import('./notify.js');

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16, 7)]);
// minimal MP4-ish header: size box + 'ftyp' at offset 4
const MP4 = Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(12, 1)]);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('decodeBroadcastMedia: JPEG photo and MP4 video accepted, junk / oversized / unknown kind refused', () => {
  const photo = decodeBroadcastMedia('photo', `data:image/jpeg;base64,${JPEG.toString('base64')}`);
  assert.equal(photo.ok, true);
  if (photo.ok) assert.deepEqual(photo.data, JPEG);

  assert.equal(decodeBroadcastMedia('video', MP4.toString('base64')).ok, true);

  // not base64
  assert.equal(decodeBroadcastMedia('photo', 'not base64!!').ok, false);
  // a photo that is not a JPEG
  assert.equal(decodeBroadcastMedia('photo', Buffer.from('<svg>').toString('base64')).ok, false);
  // a video that is not MP4
  assert.equal(decodeBroadcastMedia('video', JPEG.toString('base64')).ok, false);
  // oversized
  assert.equal(decodeBroadcastMedia('photo', 'A'.repeat(4_500_000)).ok, false);
  assert.equal(decodeBroadcastMedia('video', 'A'.repeat(23_000_000)).ok, false);
  // unknown kind, empty
  assert.equal(decodeBroadcastMedia('gif', JPEG.toString('base64')).ok, false);
  assert.equal(decodeBroadcastMedia('photo', '').ok, false);
});

test('saveBroadcastMedia: forwards to the owner chat and stores the returned file_id', async () => {
  setNotifyBot({
    api: {
      sendPhoto: async () => ({ photo: [{ file_id: 'small' }, { file_id: 'large' }] }),
      sendVideo: async () => ({ video: { file_id: 'vid1' } }),
    },
  } as never);

  const photo = await saveBroadcastMedia('photo', JPEG);
  assert.equal(photo.ok, true);
  if (!photo.ok) return;
  const stored = consumeBroadcastMedia(photo.media.id);
  assert.ok(stored);
  assert.equal(stored?.kind, 'photo');
  assert.equal(stored?.fileId, 'large', 'the largest photo size is used');

  const video = await saveBroadcastMedia('video', MP4);
  assert.equal(video.ok, true);
  if (!video.ok) return;
  assert.equal(consumeBroadcastMedia(video.media.id)?.fileId, 'vid1');

  // without the bot there is nothing to store
  setNotifyBot(null);
  assert.equal((await saveBroadcastMedia('photo', JPEG)).ok, false);
});

test('consumeBroadcastMedia: the file_id is handed out once — media is one-shot', async () => {
  try {
    setNotifyBot({
      api: { sendPhoto: async () => ({ photo: [{ file_id: 'one-shot' }] }) },
    } as never);

    const saved = await saveBroadcastMedia('photo', JPEG);
    assert.equal(saved.ok, true);
    if (!saved.ok) return;
    const first = consumeBroadcastMedia(saved.media.id);
    assert.deepEqual(first, { kind: 'photo', fileId: 'one-shot' });
    // after the broadcast used it, the row is gone
    assert.equal(consumeBroadcastMedia(saved.media.id), null);
  } finally {
    setNotifyBot(null);
  }
});

test('saveBroadcastMedia: Telegram rejection and missing file_id are reported, not thrown', async () => {
  try {
    setNotifyBot({
      api: { sendPhoto: async () => { throw new Error('Bad Request: invalid file contents'); } },
    } as never);
    const rejected = await saveBroadcastMedia('photo', JPEG);
    assert.equal(rejected.ok, false);

    setNotifyBot({ api: { sendPhoto: async () => ({ photo: [] }) } } as never);
    const empty = await saveBroadcastMedia('photo', JPEG);
    assert.equal(empty.ok, false);
    if (!empty.ok) assert.match(empty.error, /file_id/);
  } finally {
    setNotifyBot(null);
  }
});

test('broadcastMedia: every user gets the stored file_id with the caption', async () => {
  for (let tg = 1; tg <= 3; tg++) {
    db.prepare('INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, NULL, 50000, ?, ?)').run(
      tg,
      Date.now(),
      Date.now(),
    );
  }
  const sent: Array<[unknown, unknown, unknown]> = [];
  setNotifyBot({
    api: {
      sendPhoto: async (chat: unknown, fileId: unknown, opts: { caption?: string } | undefined) => {
        sent.push([chat, fileId, opts?.caption]);
        return {};
      },
    },
  } as never);

  const res = await broadcastMedia('photo', 'large', 'Промокоды в канале', true);
  assert.deepEqual(res, { sent: 3, total: 3 });
  assert.equal(sent.length, 3);
  assert.ok(sent.every(([chat, fileId, caption]) => fileId === 'large' && caption === 'Промокоды в канале'));
  assert.deepEqual(
    sent.map(([chat]) => chat),
    [1, 2, 3],
  );
  setNotifyBot(null);
});

test('broadcastMedia: a blocked user does not stop the fan-out', async () => {
  try {
    setNotifyBot({
      api: {
        sendPhoto: async (chat: unknown) => {
          if (chat === 2) throw new Error('Forbidden: bot was blocked by the user');
          return {};
        },
      },
    } as never);
    const res = await broadcastMedia('photo', 'large', 'напоминание', false);
    assert.deepEqual(res, { sent: 2, total: 3 });
  } finally {
    setNotifyBot(null);
  }
});
