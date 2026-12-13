import { Bot, InlineKeyboard } from 'grammy';
import { SHOP_ITEMS, type ShopItemId } from '@burnomer/shared';
import { config } from './config.js';
import { db } from './db/index.js';
import { grantItem } from './game.js';

export function createBot(): Bot | null {
  if (!config.botToken) return null;
  const bot = new Bot(config.botToken);

  bot.command('start', async (ctx) => {
    const canWebApp = config.webappUrl.startsWith('https://');
    const keyboard = canWebApp
      ? { reply_markup: new InlineKeyboard().webApp('🎰 Открыть игру', config.webappUrl) }
      : undefined;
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
        canWebApp
          ? 'Жми кнопку ниже и начинай крутить!'
          : 'Открытие мини-аппа внутри Telegram появится совсем скоро!',
      ].join('\n'),
      keyboard,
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

  // Telegram Stars payments: confirm checkout, then deliver the item.
  bot.on('pre_checkout_query', (ctx) => ctx.answerPreCheckoutQuery(true));

  bot.on('message:successful_payment', async (ctx) => {
    const payment = ctx.message.successful_payment;
    const [kind, itemId, tgId] = payment.invoice_payload.split(':');
    if (kind !== 'item') return;
    const item = SHOP_ITEMS[itemId as ShopItemId];
    if (!item) return;
    const payerId = Number(tgId);
    // Credit the payer (matched by Telegram id, payload id is a fallback)
    const tgIdFinal = ctx.from?.id ?? payerId;
    const row = db.prepare('SELECT id FROM users WHERE tg_id = ?').get(tgIdFinal) as
      | { id: number }
      | undefined;
    if (!row) return;
    grantItem(row.id, item.id);
    const appKeyboard = config.webappUrl.startsWith('https://')
      ? {
          reply_markup: {
            inline_keyboard: [[{ text: '🎰 Открыть BurNomer', web_app: { url: config.webappUrl } }]],
          },
        }
      : {};
    await ctx
      .reply(
        `✅ «${item.name}» куплен за ${item.priceStars}⭐ и добавлен в инвентарь! Активируй его в разделе «Магазин».`,
        appKeyboard,
      )
      .catch(() => {});
  });

  bot.catch((err) => {
    console.error('[bot] handler error:', err instanceof Error ? err.message : err);
  });

  return bot;
}

export async function startBot(bot: Bot): Promise<'webhook' | 'polling'> {
  // Blue "Играть" menu button next to the input field — the mini app entry point
  if (config.webappUrl.startsWith('https://')) {
    await bot.api
      .setChatMenuButton({
        menu_button: { type: 'web_app', text: 'Играть', web_app: { url: config.webappUrl } },
      })
      .then(() => console.log('[bot] menu button set to web app'))
      .catch((e) => console.error('[bot] setChatMenuButton failed:', e instanceof Error ? e.message : e));
  }
  if (config.webhookUrl) {
    await bot.init();
    await bot.api.setWebhook(`${config.webhookUrl}/bot/${config.webhookSecret}`, {
      drop_pending_updates: false,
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
