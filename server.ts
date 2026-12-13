/**
 * MineAgentCarft — Copyright (c) 2026 Md. Abir Hossain. All Rights Reserved.
 * Proprietary software. No copying, modification, porting (including with AI),
 * rebranding, hosting or commercial use without prior written permission of
 * Md. Abir Hossain. See LICENSE in the repository root.
 * Ownership fingerprint: MAC-AH-2026-0FE938B72DACA833
 */
import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import { createServer as createHttpServer } from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { MODEL_OPTIONS, type CompanionChatRequest } from './src/types/game.ts';
import {
  MODEL_NAME,
  discoverAndFilterModels,
  type ApiKeyOverrides,
} from './src/server/modelRegistry.ts';
import {
  createGoogleAiClient,
  runCompanionChatOrchestration,
} from './src/ai/companionOrchestrator.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

function readServerOrHeaderKeys(req: Request): ApiKeyOverrides {
  const headerGemini = req.header('x-gemini-key')?.trim() || '';
  const headerGroq = req.header('x-groq-key')?.trim() || '';
  const headerOpenRouter = req.header('x-openrouter-key')?.trim() || '';

  return {
    geminiKey: headerGemini || process.env.GEMINI_API_KEY || '',
    groqKey: headerGroq || process.env.GROQ_API_KEY || '',
    openRouterKey: headerOpenRouter || process.env.OPENROUTER_API_KEY || '',
  };
}

async function startServer() {
  const app = express();
  const httpServer = createHttpServer(app);
  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      model: MODEL_NAME,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
      hasGroqKey: Boolean(process.env.GROQ_API_KEY),
      hasOpenRouterKey: Boolean(process.env.OPENROUTER_API_KEY),
    });
  });

  app.get('/api/models', async (req: Request, res: Response) => {
    const keys = readServerOrHeaderKeys(req);
    try {
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const registry = await discoverAndFilterModels(
        forceRefresh,
        (overrideKey) => createGoogleAiClient(overrideKey || keys.geminiKey || '', false),
        keys
      );
      res.json(registry);
    } catch (err: unknown) {
      const autoOpt = MODEL_OPTIONS.find((m) => m.id === 'auto')!;
      const localOpts = MODEL_OPTIONS.filter((m) => m.group === 'local_hf');
      res.json({
        ok: false,
        models: [autoOpt, ...localOpts],
        providers: {
          groq: { configured: Boolean(keys.groqKey), workingCount: 0, totalDiscovered: 0 },
          google: { configured: Boolean(keys.geminiKey), workingCount: 0 },
          openrouter: { configured: Boolean(keys.openRouterKey), workingCount: 0 },
        },
        checkedAt: Date.now(),
        error: err instanceof Error ? err.message : 'Model discovery failed',
      });
    }
  });

  app.post('/api/companion/chat', async (req: Request, res: Response) => {
    const body = req.body as CompanionChatRequest;
    const keys = readServerOrHeaderKeys(req);
    const result = await runCompanionChatOrchestration(body, keys, { isBrowser: false });
    res.status(200).json(result);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !hmrDisabled,
        ws: hmrDisabled ? false : { server: httpServer },
      },
      plugins: hmrDisabled
        ? [
            {
              name: 'disable-hmr-client-ws',
              enforce: 'post' as const,
              transform(code: string, id: string) {
                const cleanId = id.split('?')[0].replace(/\\/g, '/');
                if (cleanId.endsWith('/vite/dist/client/client.mjs')) {
                  return {
                    code: code.replace(
                      /let wsTransport = createWebSocketModuleRunnerTransport\(\{[\s\S]*?\}\);/,
                      'let wsTransport = { async connect() {}, async disconnect() {}, send() {} };'
                    ),
                    map: null,
                  };
                }
              },
            },
          ]
        : [],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (
            filePath.endsWith('.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (req: Request, res: Response) => {
      // Never return index.html for missing JS/CSS/WASM/asset files (avoids MIME errors & blank PWA screens)
      if (
        req.path.startsWith('/assets/') ||
        /\.(?:js|mjs|css|wasm|png|jpg|jpeg|svg|ico|json|webmanifest|woff2?|map)$/i.test(req.path)
      ) {
        res.status(404).end();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`MineAI World server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
