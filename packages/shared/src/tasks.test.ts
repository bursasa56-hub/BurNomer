import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHANNEL_CHAT_URL, CHANNEL_URL } from './social';
import { SOCIAL_TASKS, isSubscriber } from './tasks';

test('channel and chat links point to the owner accounts', () => {
  assert.equal(CHANNEL_URL, 'https://t.me/BurNomerNews');
  assert.equal(CHANNEL_CHAT_URL, 'https://t.me/BurNomerNewsChat');
});

test('subscription tasks: one for the channel, one for the chat, 5 000 each', () => {
  assert.deepEqual(
    SOCIAL_TASKS.map((t) => t.id),
    ['sub_channel', 'sub_chat'],
  );
  const [channel, chat] = SOCIAL_TASKS;
  assert.equal(channel?.url, CHANNEL_URL);
  assert.equal(chat?.url, CHANNEL_CHAT_URL);
  assert.equal(channel?.chat, '@BurNomerNews');
  assert.equal(chat?.chat, '@BurNomerNewsChat');
  assert.ok(SOCIAL_TASKS.every((t) => t.reward === 5000));
});

test('isSubscriber: members, admins and the creator count; left / kicked do not', () => {
  assert.equal(isSubscriber({ status: 'member' }), true);
  assert.equal(isSubscriber({ status: 'administrator' }), true);
  assert.equal(isSubscriber({ status: 'creator' }), true);
  assert.equal(isSubscriber({ status: 'left' }), false);
  assert.equal(isSubscriber({ status: 'kicked' }), false);
  // a restricted user who is still in the chat counts as subscribed
  assert.equal(isSubscriber({ status: 'restricted', is_member: true }), true);
  assert.equal(isSubscriber({ status: 'restricted', is_member: false }), false);
});
