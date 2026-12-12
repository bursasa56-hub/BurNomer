import { Bot, InlineKeyboard } from 'grammy';
import { config } from './config.js';

export function createBot(): Bot | null {
  if (!config.botToken) return null;
  const bot = new Bot(config.botToken);

  bot.command('start', async (ctx) => {
    const keyboard = new InlineKeyboard().webApp('🎰 Открыть игру', config.webappUrl);
    await ctx.reply(
      [
        '🔥 Добро пожаловать в BurNomer!',
        '',
        'это игра про номерные знаки: крути номера, выбивай редкие экземпляры,',
        'продавай их или собирай коллекцию.',
        '',
        '🎲 От Обычного до Секретного — чем круче номер, тем дороже',
        '💰 Экипированные номера приносят пассивный доход',
        '🎁 Ежедневные награды и прокачка удачи, скорости и автопрокрутки',
        '🏆 Таблица лидеров — стань первым в BurNomer',
        '',
        'Жми кнопку ниже и начинай крутить!',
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
