import { Bot, InlineKeyboard } from 'grammy';
import { SHOP_ITEMS, type ShopItemId } from '@burnomer/shared';
import { config } from './config.js';
import { db } from './db/index.js';
import { grantItem } from './game.js';
import { grantPremium, getActivePass } from './pass.js';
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

/** The bot's own @username (from getMe) — used to build referral deep links */
export const botInfo: { username: string | null } = { username: null };

export function createBot(): Bot | null {
  if (!config.botToken) return null;
  const bot = new Bot(config.botToken);

  bot.command('start', async (ctx) => {
    const payload = (ctx.match ?? '').toString().trim();
    // Referral deep link (/start ref_<tgId>): greet the invited friend and hand
    // out the startapp link — opening it passes the payload into the mini app
    if (payload.startsWith('ref_')) {
      const joinUrl = botInfo.username ? `https://t.me/${botInfo.username}?startapp=${payload}` : null;
      const keyboard = joinUrl
        ? {
            reply_markup: {
              inline_keyboard: [
                [{ text: '🎰 Играть по приглашению', url: joinUrl }],
                ...(config.webappUrl.startsWith('https://')
                  ? [[{ text: 'Открыть BurNomer', web_app: { url: config.webappUrl } }]]
                  : []),
              ],
            },
          }
        : appKeyboardBody();
      await ctx.reply(
        [
          '🎉 Тебя пригласили в BurNomer — игру про автомобильные номера!',
          '',
          'Жми «Играть по приглашению»: создашь аккаунт, привязанный к пригласившему,',
          'и он получит награду, когда ты поиграешь 5 минут.',
        ].join('\n'),
        keyboard,
      );
      return;
    }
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
      const row = db.prepare('SELECT id, pass_premium_pass_id FROM users WHERE tg_id = ?').get(tgIdFinal) as
        | { id: number; pass_premium_pass_id: number | null }
        | undefined;
      if (!row || !Number.isInteger(passId)) return;
      // Invoices outlive passes: paying a stale invoice must not grant premium
      // for a dead pass — refund instead of taking the stars for nothing
      const pass = getActivePass();
      if (!pass || pass.id !== passId) {
        try {
          await ctx.api.refundStarPayment(tgIdFinal, payment.telegram_payment_charge_id);
          await ctx.reply('⏳ Пасс уже завершился — платёж возвращён', appKeyboardBody()).catch(() => {});
        } catch (e) {
          console.error('[bot] pass refund failed:', e instanceof Error ? e.message : e);
          await ctx
            .reply('⚠️ Пасс уже завершился. Напиши в поддержку — вернём звёзды вручную.', appKeyboardBody())
            .catch(() => {});
        }
        return;
      }
      if (row.pass_premium_pass_id === pass.id) {
        try {
          await ctx.api.refundStarPayment(tgIdFinal, payment.telegram_payment_charge_id);
          await ctx.reply('У тебя уже есть платный пропуск — платёж возвращён', appKeyboardBody()).catch(() => {});
        } catch (e) {
          console.error('[bot] pass refund failed:', e instanceof Error ? e.message : e);
          await ctx
            .reply('⚠️ У тебя уже есть платный пропуск. Напиши в поддержку — вернём звёзды вручную.', appKeyboardBody())
            .catch(() => {});
        }
        return;
      }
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
    botInfo.username = bot.botInfo.username ?? null;
    await bot.api.setWebhook(`${config.webhookUrl}/bot/${config.webhookSecret}`, {
      drop_pending_updates: false,
    });
    return 'webhook';
  }
  // Long polling (development)
  void bot.start({
    drop_pending_updates: true,
    onStart: () => {
      botInfo.username = bot.botInfo.username ?? null;
      console.log('[bot] long polling started');
    },
  });
  return 'polling';
}
