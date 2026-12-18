import { Bot, InlineKeyboard } from 'grammy';
import { SHOP_ITEMS, type ShopItemId } from '@burnomer/shared';
import { config } from './config.js';
import { db } from './db/index.js';
import { grantItem } from './game.js';
import { grantPremium } from './pass.js';
import { creditSeasonItem } from './season.js';
import { verifyWheelToken } from './wheel.js';

function appKeyboardBody() {
  return config.webappUrl.startsWith('https://')
    ? {
        reply_markup: {
          inline_keyboard: [[{ text: '🎰 Открыть BurNomer', web_app: { url: config.webappUrl } }]],
        },
      }
    : {};
}

export function createBot(): Bot | null {
  if (!config.botToken) return null;
  const bot = new Bot(config.botToken);

  bot.command('start', async (ctx) => {
    const canWebApp = config.webappUrl.startsWith('https://');
    const keyboard = canWebApp
      ? { reply_markup: new InlineKeyboard().webApp('Открыть BurNomer', config.webappUrl) }
      : undefined;
    await ctx.reply(
      [
        'Добро пожаловать в BurNomer — игру про автомобильные номера.',
        '',
        'Генератор выдаёт случайные номера. Чем реже комбинация, тем выше её цена:',
        'от обычных номеров до легендарных, которые встречаются раз на миллион.',
        '',
        'Что можно делать:',
        '• Крутить номера и продавать их на рынке',
        '• Ставить лучшие номера в слоты — они приносят пассивный доход',
        '• Забирать ежедневные награды и прокачивать удачу, скорость и слоты',
        '• Соревноваться с другими игроками в таблице лидеров',
        '',
        canWebApp
          ? 'Нажми «Открыть BurNomer» ниже и сделай первую крутку.'
          : 'Открытие мини-аппа внутри Telegram появится совсем скоро!',
      ].join('\n'),
      keyboard,
    );
  });

  bot.command('help', async (ctx) => {
    await ctx.reply(
      [
        'Как играть:',
        '• Крути номера в разделе «Генератор» — редкие комбинации ценнее',
        '• Продавай номера системе или выставляй на рынок другим игрокам',
        '• Ставь номера в слоты — они приносят доход каждый час',
        '• Раз в сутки забирай ежедневную награду',
        '• Прокачивай скорость, удачу, мультипрокрутку и количество слотов',
        '',
        'Редкости: обычный → необычный → редкий → эпический → мифический → легендарный → секрет',
      ].join('\n'),
    );
  });

  // Telegram Stars payments: confirm checkout, then deliver the item.
  bot.on('pre_checkout_query', (ctx) => ctx.answerPreCheckoutQuery(true));

  bot.on('message:successful_payment', async (ctx) => {
    const payment = ctx.message.successful_payment;
    const seg = payment.invoice_payload.split(':');
    const kind = seg[0];
    // Колесо фортуны: приз выбран при запросе прокрутки, токен привязывает
    // его к оплате. wheel — обычный режим, swheel — инвентарь розыгрыша
    if (kind === 'wheel' || kind === 'swheel') {
      const verified = verifyWheelToken(seg[1] ?? '');
      if (!verified) return;
      const item = SHOP_ITEMS[verified.itemId];
      if (!item) return;
      const tgIdFinal = ctx.from?.id ?? verified.tgId;
      const row = db.prepare('SELECT id FROM users WHERE tg_id = ?').get(tgIdFinal) as
        | { id: number }
        | undefined;
      if (!row) return;
      if (verified.mode === 'season') creditSeasonItem(row.id, item.id);
      else grantItem(row.id, item.id);
      await ctx
        .reply(
          `🎰 Колесо фортуны — выпал «${item.name}»! ${
            verified.mode === 'season' ? 'Уже в инвентаре розыгрыша' : 'Забирай в инвентаре магазина'
          }.`,
          appKeyboardBody(),
        )
        .catch(() => {});
      return;
    }
    if (kind === 'season') {
      const item = SHOP_ITEMS[seg[1] as ShopItemId];
      if (!item) return;
      const tgIdFinal = ctx.from?.id ?? Number(seg[2]);
      const row = db.prepare('SELECT id FROM users WHERE tg_id = ?').get(tgIdFinal) as
        | { id: number }
        | undefined;
      if (!row) return;
      const credited = creditSeasonItem(row.id, item.id);
      const where = credited === 'season' ? 'инвентарь розыгрыша' : 'основной инвентарь (розыгрыш уже закончился)';
      await ctx
        .reply(`✅ «${item.name}» куплен за ${payment.total_amount}⭐ — зачислено в ${where}!`, appKeyboardBody())
        .catch(() => {});
      return;
    }
    if (kind === 'pass') {
      const passId = Number(seg[1]);
      const tgIdFinal = ctx.from?.id ?? Number(seg[2]);
      const row = db.prepare('SELECT id FROM users WHERE tg_id = ?').get(tgIdFinal) as { id: number } | undefined;
      if (!row || !Number.isInteger(passId)) return;
      grantPremium(row.id, passId);
      await ctx
        .reply('🎫 Платный пропуск активирован! Премиум-награды уже пройденных уровней ждут в пассе.', appKeyboardBody())
        .catch(() => {});
      return;
    }
    if (kind !== 'item') return;
    const item = SHOP_ITEMS[seg[1] as ShopItemId];
    if (!item) return;
    const payerId = Number(seg[2]);
    // Credit the payer (matched by Telegram id, payload id is a fallback)
    const tgIdFinal = ctx.from?.id ?? payerId;
    const row = db.prepare('SELECT id FROM users WHERE tg_id = ?').get(tgIdFinal) as
      | { id: number }
      | undefined;
    if (!row) return;
    grantItem(row.id, item.id);
    await ctx
      .reply(
        `✅ «${item.name}» куплен за ${item.priceStars}⭐ и добавлен в инвентарь! Активируй его в разделе «Магазин».`,
        appKeyboardBody(),
      )
      .catch(() => {});
  });

  bot.catch((err) => {
    console.error('[bot] handler error:', err instanceof Error ? err.message : err);
  });

  return bot;
}

export async function startBot(bot: Bot): Promise<'webhook' | 'polling'> {
  // Clean public profile texts (replace whatever was set via BotFather)
  await bot.api
    .setMyDescription(
      'Генератор автомобильных номеров: крути, выбивай редкие комбинации, продавай их на рынке и поднимайся в таблице лидеров.',
    )
    .catch((e) => console.error('[bot] setMyDescription failed:', e instanceof Error ? e.message : e));
  await bot.api
    .setMyShortDescription('Крути номера, выбивай редкие комбинации и собирай свою коллекцию.')
    .catch((e) => console.error('[bot] setMyShortDescription failed:', e instanceof Error ? e.message : e));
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
