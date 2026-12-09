import { Bot, InlineKeyboard } from 'grammy';
import { config } from './config.js';

export function createBot(): Bot | null {
  if (!config.botToken) return null;
  const bot = new Bot(config.botToken);

  bot.command('start', async (ctx) => {
    const keyboard = new InlineKeyboard().webApp('🎰 Играть', config.webappUrl);
    await ctx.reply(
      [
        '🔥 Добро пожаловать в BurNomer!',
        '',
        'Крути номерные знаки, продавай их или собирай коллекцию,',
        'прокачивай удачу, скорость и автопрокрутку.',
        '',
        'Нажми кнопку ниже, чтобы начать игру:',
      ].join('\n'),
      { reply_markup: keyboard },
    );
  });

  bot.command('help', async (ctx) => {
    await ctx.reply(
      [
        '📌 Как играть:',
        '• Крути номера — цена зависит от редкости и модификаторов',
        '• Продавай обычные, оставляй редкие в коллекцию',
        '• Номера в слотах приносят пассивный доход',
        '• Прокачивай скорость, удачу, автопрокрутку и слоты',
      ].join('\n'),
    );
  });

  return bot;
}

export async function startBot(bot: Bot): Promise<'webhook' | 'polling'> {
  if (config.webhookUrl) {
    await bot.api.setWebhook(`${config.webhookUrl}/bot/${config.webhookSecret}`, {
      drop_pending_updates: true,
    });
    return 'webhook';
  }
  // Long polling (development)
  void bot.start({
    drop_pending_updates: true,
    onStart: () => console.log('[bot] long polling started'),
  });
  return 'polling';
}
