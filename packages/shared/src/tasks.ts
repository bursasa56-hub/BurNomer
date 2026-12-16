import { CHANNEL_CHAT_URL, CHANNEL_CHAT_USERNAME, CHANNEL_URL, CHANNEL_USERNAME } from './social';

/** One-time reward for every subscription task */
export const SOCIAL_TASK_REWARD = 5_000;

export type SocialTaskId = 'sub_channel' | 'sub_chat';

export interface SocialTask {
  id: SocialTaskId;
  title: string;
  description: string;
  /** Where the «Подписаться» button leads */
  url: string;
  /** Telegram chat the bot checks through getChatMember */
  chat: string;
  reward: number;
}

/** Subscription tasks shown under the daily rewards */
export const SOCIAL_TASKS: SocialTask[] = [
  {
    id: 'sub_channel',
    title: 'Подпишись на наш канал',
    description: 'Промокоды, розыгрыши и призы — в TG-канале',
    url: CHANNEL_URL,
    chat: `@${CHANNEL_USERNAME}`,
    reward: SOCIAL_TASK_REWARD,
  },
  {
    id: 'sub_chat',
    title: 'Вступи в чат канала',
    description: 'Общение с игроками и новости — в чате',
    url: CHANNEL_CHAT_URL,
    chat: `@${CHANNEL_CHAT_USERNAME}`,
    reward: SOCIAL_TASK_REWARD,
  },
];

export interface SocialTaskState {
  id: SocialTaskId;
  completed: boolean;
  completedAt: number | null;
}

/** Minimal shape of the Bot API ChatMember reply */
export interface ChatMemberLike {
  status: string;
  /** Only present on `restricted` members */
  is_member?: boolean;
}

/** creator / administrator / member (and a restricted user who is still in
 *  the chat) count as subscribed; left / kicked do not */
export function isSubscriber(member: ChatMemberLike): boolean {
  if (member.status === 'creator' || member.status === 'administrator' || member.status === 'member') return true;
  return member.status === 'restricted' && member.is_member === true;
}
