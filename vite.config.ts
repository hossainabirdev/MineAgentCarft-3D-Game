/**
 * MineAgentCarft — Copyright (c) 2026 Md. Abir Hossain. All Rights Reserved.
 * Proprietary software. No copying, modification, porting (including with AI),
 * rebranding, hosting or commercial use without prior written permission of
 * Md. Abir Hossain. See LICENSE in the repository root.
 * Ownership fingerprint: MAC-AH-2026-0FE938B72DACA833
 */
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const MAX_WASM_BYTES = 20 * 1024 * 1024;

function pruneLargeWasmPlugin() {
  return {
    name: 'prune-large-wasm-assets',
    apply: 'build' as const,
    generateBundle(_options: unknown, bundle: Record<string, { type: string; source?: string | Uint8Array }>): void {
      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (
          chunk.type === 'asset' &&
          fileName.endsWith('.wasm') &&
          chunk.source !== undefined &&
          Buffer.byteLength(chunk.source) > MAX_WASM_BYTES
        ) {
          delete bundle[fileName];
        }
      }
    },
    closeBundle(error?: Error): void {
      if (error) {
        return;
      }
      const distDir = path.resolve(import.meta.dirname, 'dist');
      const pruneDir = (dir: string): void => {
        if (!fs.existsSync(dir)) return;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            pruneDir(full);
          } else if (entry.name.endsWith('.wasm') && fs.statSync(full).size > MAX_WASM_BYTES) {
            fs.rmSync(full, { force: true });
          }
        }
      };
      pruneDir(distDir);

      const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
      const distAssets = path.resolve(distDir, 'src/assets');
      if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
        fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
      }
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
        manifest: {
          id: '/',
          name: 'MineAI World',
          short_name: 'MineAI World',
          description: 'An interactive 3D voxel sandbox world where an embodied AI companion talks with you and builds anything out of blocks in real time.',
          theme_color: '#020617',
          background_color: '#020617',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          globIgnores: ['**/*.wasm'],
          navigateFallbackDenylist: [/^\/api\//, /^\/assets\//, /\.[a-z0-9]+$/i],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      // Copies src/assets into dist/ and strips >20 MB .wasm files for Cloudflare Pages 25 MiB limit.
      pruneLargeWasmPlugin(),
    ],
    worker: {
      plugins: () => [pruneLargeWasmPlugin()],
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
