import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// The repo-root `.env` is shared with the Flask backend; only VITE_* variables reach the browser.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '..', '');
  const proxyTarget = env.VITE_DEV_PROXY_TARGET || 'http://127.0.0.1:5000';

  return {
    envDir: '..',
    plugins: [
      react(),
      VitePWA({
        // 'prompt': a new version is only applied when the user agrees, so an update
        // can never reload the page in the middle of reading or editing.
        registerType: 'prompt',
        includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
        manifest: {
          name: 'Personal Digital Library',
          short_name: 'PDL',
          description: 'Discover and read books offline, and organise your personal PDF, DOCX and TXT documents.',
          theme_color: '#6d4ae0',
          background_color: '#ece7fb',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          scope: '/',
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            {
              src: 'icons/icon-maskable-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          // Precache the app shell only. API responses are never cached by the service worker
          // (they may contain private data); offline data lives in IndexedDB/OPFS instead.
          // .mjs = PDF.js worker; pdfjs/** = fonts/CMaps copied by scripts/copy-pdfjs-assets.mjs.
          // Both are needed to open PDFs offline.
          globPatterns: ['**/*.{js,mjs,css,html,svg,png,ico,woff2}', 'pdfjs/**/*.{bcmap,pfb,ttf}'],
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//],
          cleanupOutdatedCaches: true,
        },
      }),
    ],
    server: {
      port: 5173,
      proxy: { '/api': { target: proxyTarget, changeOrigin: false } },
    },
    test: {
      environment: 'node',
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}'],
      css: false,
    },
  };
});
