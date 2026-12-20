import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: '/app/',
  define: {
    // channel/chat usernames are env-overridable server-side; here they are
    // baked at build time (test image is built with different ARGs)
    'process.env.CHANNEL_USERNAME': JSON.stringify(process.env.CHANNEL_USERNAME || 'BurNomerNews'),
    'process.env.CHANNEL_CHAT_USERNAME': JSON.stringify(
      process.env.CHANNEL_CHAT_USERNAME || 'BurNomerNewsChat',
    ),
  },
  build: {
    // Never inline assets as data: URLs — iOS is picky about data-URL audio,
    // and the sound engine relies on real file URLs (see src/sounds.ts)
    assetsInlineLimit: 0,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
});
