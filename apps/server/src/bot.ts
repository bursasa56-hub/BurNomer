import { Bot, InlineKeyboard } from 'grammy';
import { SHOP_ITEMS, type ShopItemId } from '@burnomer/shared';
import { config } from './config.js';
import { db } from './db/index.js';
import { grantItem } from './game.js';
import { grantPremium, getActivePass } from './pass.js';
import { creditSeasonItem } from './season.js';
import { verifyWheelToken } from './wheel.js';
import { recordReferralStart } from './referrals.js';
import { checkBotCaptcha, hasPendingBotCaptcha, issueBotCaptcha, pendingTaskText } from './botCaptcha.js';
import { getActiveSeason, raffleDetailsText, seasonTimeLeftText } from './season.js';
import { sendSeasonBanner } from './notify.js';

function appKeyboardBody() {
  return config.webappUrl.startsWith('https://')
    ? {
        reply_markup: {
          inline_keyboard: [[{ text: '🎰 Открыть BurNomer', web_app: { url: config.webappUrl } }]],
        },
      }
    : {};
}

/** The bot's own @username and Main-Mini-App flag (from getMe) — used to build
 *  referral deep links. Without an attached Main Mini App, ?startapp= links do
 *  NOT open the app — the ?start= command format is used instead */
export const botInfo: { username: string | null; hasMainWebApp: boolean } = {
  username: null,
  hasMainWebApp: false,
};

/** ref_ payload of the pending referral captcha, per friend (for the join button) */
const pendingRefPayload = new Map<number, string>();

function captchaTaskText(tgId: number): string | null {
  return pendingTaskText(tgId);
}

export function createBot(): Bot | null {
  if (!config.botToken) return null;
  const bot = new Bot(config.botToken);

  bot.command('start', async (ctx) => {
    const payload = (ctx.match ?? '').toString().trim();
    // Referral deep link (/start ref_<tgId>): notify the inviter right away,
    // then gate the friend behind a bot-chat captcha before they can proceed
    if (payload.startsWith('ref_')) {
      const refTgId = Number(payload.slice(4));
      const fromTgId = ctx.from?.id ?? 0;
      const result =
        Number.isFinite(refTgId) && refTgId > 0
          ? recordReferralStart(fromTgId, refTgId)
          : { ok: false as const, notified: false, reason: 'no_inviter' as const };
      if (!result.ok) {
        await ctx.reply(
          result.reason === 'self'
            ? '🙂 Это твоя же ссылка — приглашать самого себя не получится.'
            : result.reason === 'existing'
              ? [
                  '🙂 Ты уже играешь в BurNomer — твой аккаунт был создан раньше.',
                  'Реферальная программа засчитывает только новых игроков, поэтому',
                  'привязаться к пригласившему по этой ссылке уже нельзя — награда не начислится.',
                ].join('\n')
              : 'Эта ссылка недействительна. Попроси у друга новую или открой BurNomer из меню ниже.',
          appKeyboardBody(),
        );
        return;
      }
      // captcha gate: solve before using the bot
      pendingRefPayload.set(fromTgId, payload);
      const task = issueBotCaptcha(fromTgId);
      await ctx.reply(
        [
          '🎉 Тебя пригласили в BurNomer — игру про автомобильные номера!',
          '',
          `🔐 Сначала подтверди, что ты не робот: реши пример <b>${task}</b> и отправь ответ числом.`,
        ].join('\n'),
        { parse_mode: 'HTML' },
      );
      return;
    }
    // a pending referral captcha gates the bot until it is solved
    const fromId = ctx.from?.id ?? 0;
    if (hasPendingBotCaptcha(fromId)) {
      await ctx.reply(`🔐 Сначала реши пример: <b>${captchaTaskText(fromId) ?? issueBotCaptcha(fromId)}</b> — и отправь ответ числом.`, {
        parse_mode: 'HTML',
      });
      return;
    }
    const canWebApp = config.webappUrl.startsWith('https://');
    const keyboard = canWebApp
      ? { reply_markup: new InlineKeyboard().webApp('Открыть BurNomer', config.webappUrl) }
      : undefined;
    // active raffle → announce it right in the greeting (the name/number is
    // admin-only info, players get the timer instead)
    const season = getActiveSeason();
    const lines = [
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
    ];
    if (season) {
      lines.push(
        '',
        `🎁 Сейчас проходит розыгрыш — до итогов осталось ${seasonTimeLeftText(season.ends_at)}.`,
        'Успей занять место в топе!',
      );
    }
    lines.push(canWebApp ? 'Нажми «Открыть BurNomer» ниже и сделай первую крутку.' : 'Открытие мини-аппа внутри Telegram появится совсем скоро!');
    await ctx.reply(lines.join('\n'), keyboard);
    // second post: the season banner with the full rundown (prizes, rules, timer)
    if (season) {
      const details = raffleDetailsText();
      if (details) {
        try {
          await sendSeasonBanner(ctx.chat.id, details);
        } catch (e) {
          console.error('[bot] raffle post failed:', e instanceof Error ? e.message : e);
        }
      }
    }
  });

  bot.command('help', async (ctx) => {
    // the referral captcha gate applies to help too
    const fromId = ctx.from?.id ?? 0;
    if (hasPendingBotCaptcha(fromId)) {
      await ctx.reply(
        `🔐 Сначала реши пример: <b>${captchaTaskText(fromId) ?? issueBotCaptcha(fromId)}</b> — и отправь ответ числом.`,
        { parse_mode: 'HTML' },
      );
      return;
    }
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

  // Referral captcha answers: plain text while a task is pending
  bot.on('message:text', async (ctx) => {
    const fromId = ctx.from?.id ?? 0;
    if (!hasPendingBotCaptcha(fromId)) return;
    const res = checkBotCaptcha(fromId, ctx.message.text);
    if (res.status === 'solved') {
      const payload = pendingRefPayload.get(fromId);
      pendingRefPayload.delete(fromId);
      // with a Main Mini App attached, the startapp link opens the app directly;
      // otherwise the plain web_app button is the only reliable entry
      const joinUrl =
        payload && botInfo.username && botInfo.hasMainWebApp
          ? `https://t.me/${botInfo.username}?startapp=${payload}`
          : null;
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
          '✅ Проверка пройдена!',
          '',
          'Тебя пригласили в BurNomer — игру про автомобильные номера.',
          'Нажми кнопку ниже: создашь аккаунт, привязанный к пригласившему,',
          'и он получит награду, когда ты поиграешь 5 минут.',
        ].join('\n'),
        keyboard,
      );
      return;
    }
    if (res.status === 'wrong') {
      if (res.taskText) {
        await ctx.reply(`❌ Не подошло. Новый пример: <b>${res.taskText}</b> — отправь ответ числом.`, {
          parse_mode: 'HTML',
        });
      } else {
        await ctx.reply(
          `❌ Не подошло. Осталось попыток: <b>${res.attemptsLeft}</b>. Пример: <b>${captchaTaskText(fromId)}</b>.`,
          { parse_mode: 'HTML' },
        );
      }
      return;
    }
    // expired → fresh task
    const task = issueBotCaptcha(fromId);
    await ctx.reply(`⏰ Время вышло. Новый пример: <b>${task}</b> — отправь ответ числом.`, { parse_mode: 'HTML' });
  });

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
    botInfo.hasMainWebApp = bot.botInfo.has_main_web_app === true;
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
      botInfo.hasMainWebApp = bot.botInfo.has_main_web_app === true;
      console.log('[bot] long polling started');
    },
  });
  return 'polling';
}
