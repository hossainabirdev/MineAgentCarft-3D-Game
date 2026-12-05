import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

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
      // Copies src/assets into dist/ and strips >20 MB .wasm files for Cloudflare Pages 25 MiB limit.
      pruneLargeWasmPlugin(),
    ],
    worker: {
      plugins: () => [pruneLargeWasmPlugin()],
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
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
