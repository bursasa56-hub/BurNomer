import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import { config } from './config.js';
import { registerApi } from './api.js';
import { createBot, startBot } from './bot.js';
import { startCaptchaScheduler } from './captcha.js';
import { setNotifyBot } from './notify.js';
import { startScheduler } from './scheduler.js';
import { startSeasonScheduler } from './season.js';
import { startPassScheduler } from './pass.js';

const app = Fastify({ logger: true });

await app.register(cors, { origin: true });
registerApi(app);

// Bot webhook: POST /bot/<secret>
const bot = createBot();
setNotifyBot(bot);
if (bot) {
  app.post(`/bot/${config.webhookSecret}`, async (request, reply) => {
    await bot.handleUpdate(request.body as never);
    return reply.code(200).send({ ok: true });
  });
}

// Serve built mini app in production.
// HTML is always revalidated (no-cache) so players get fresh bundles
// immediately after a deploy; hashed assets are immutable — cache hard.
if (fs.existsSync(config.staticDir)) {
  // the menu-button entry (/app, with or without a query) redirects with a
  // timestamp — the WebView can never serve a stale cached app shell
  app.get('/app', async (_req, reply) => reply.redirect(`/app/?t=${Date.now()}`));
  await app.register(fastifyStatic, {
    root: config.staticDir,
    prefix: '/app/',
    setHeaders: (res, path) => {
      if (path.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-cache');
      } else if (/\.(js|css|wav|png|jpg|svg|mp4)$/.test(path)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    },
  });
  // /app3 — fresh cache-busting path for the Telegram WebView: a new URL
  // means the device has no cached copy of it, so it must fetch the latest
  // build no matter how aggressively the old /app shell was cached
  app.get('/app3', async (_req, reply) => reply.redirect(`/app3/?t=${Date.now()}`));
  await app.register(fastifyStatic, {
    root: config.staticDir,
    prefix: '/app3/',
    decorateReply: false,
    setHeaders: (res, path) => {
      if (path.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-store');
      } else if (/\.(js|css|wav|png|jpg|svg|mp4)$/.test(path)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    },
  });
  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/app')) {
      return reply.sendFile('index.html', config.staticDir);
    }
    return reply.code(404).send({ error: 'Not found' });
  });
}

const mode = bot ? await startBot(bot) : 'disabled';
startScheduler();
startSeasonScheduler();
startPassScheduler();
startCaptchaScheduler();
await app.listen({ port: config.port, host: '0.0.0.0' });
console.log(`[server] listening on :${config.port}, bot: ${mode}, devMode: ${config.devMode}`);
