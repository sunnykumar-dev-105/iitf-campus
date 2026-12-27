import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';

// Served under /app/ on Cloudflare Pages, beside the static project website.
export default defineConfig({
  base: '/app/',
  resolve: { alias: { '@research': path.resolve(import.meta.dirname, '../../research/source') } },
  server: { port: 5181, fs: { allow: ['..', '../../research/source'] } },
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 900 },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      scope: '/app/',
      base: '/app/',
      manifest: {
        name: 'IITF Campus',
        short_name: 'IITF Campus',
        description: 'Campus sustainability decisions that protect teaching, labs and access. Research software with a fictional demo campus.',
        start_url: '/app/',
        scope: '/app/',
        display: 'standalone',
        background_color: '#f6f3ec',
        theme_color: '#1f4d3a',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: '/app/index.html',
        navigateFallbackAllowlist: [/^\/app\//],
        globPatterns: ['**/*.{js,css,html,svg,png,webp,woff2}'],
        globIgnores: ['ocr/**'],
        runtimeCaching: [
          { urlPattern: /\/app\/ocr\//, handler: 'CacheFirst', options: { cacheName: 'ocr-engine', expiration: { maxEntries: 8 } } },
        ],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: ['src/test-setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
