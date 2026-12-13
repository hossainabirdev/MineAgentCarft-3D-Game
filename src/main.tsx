/**
 * MineAgentCarft — Copyright (c) 2026 Md. Abir Hossain. All Rights Reserved.
 * Proprietary software. No copying, modification, porting (including with AI),
 * rebranding, hosting or commercial use without prior written permission of
 * Md. Abir Hossain. See LICENSE in the repository root.
 * Ownership fingerprint: MAC-AH-2026-0FE938B72DACA833
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

import { installOwnershipMarker } from './lib/copyright';
installOwnershipMarker();

async function clearAppCachesAndReload() {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // ignore cleanup failures
  }
  window.location.reload();
}

function tryOneShotCacheRecoveryReload() {
  try {
    const key = 'mineai_chunk_recover_ts';
    const last = Number(sessionStorage.getItem(key) || '0');
    if (Date.now() - last > 15000) {
      sessionStorage.setItem(key, String(Date.now()));
      void clearAppCachesAndReload();
    }
  } catch {
    // ignore storage restrictions
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    tryOneShotCacheRecoveryReload();
  });

  if (import.meta.env.DEV) {
    // Clean up any stale dev-sw.js left over from earlier PWA dev registrations
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.getRegistrations().then((regs) => {
        for (const r of regs) {
          void r.unregister();
        }
      });
    }
  } else {
    registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        void registration.update().catch(() => {});
        window.setInterval(() => {
          void registration.update().catch(() => {});
        }, 30 * 60 * 1000);
      },
      onRegisterError() {
        // Non-fatal in restricted/iframe contexts
      },
    });
  }
}

class RootErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('MineAI World UI error:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-screen w-screen items-center justify-center bg-slate-950 p-6 text-slate-100">
          <div className="max-w-md rounded-2xl border border-slate-800 bg-slate-900/95 p-6 text-center shadow-2xl">
            <h1 className="font-display text-lg font-bold text-white">
              Display Recovery Needed
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              {this.state.error.message ||
                'A graphics or display initialization issue interrupted rendering.'}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
              >
                Reload World
              </button>
              <button
                type="button"
                onClick={() => void clearAppCachesAndReload()}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
              >
                Reset Cache &amp; Reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <RootErrorBoundary>
    <App />
  </RootErrorBoundary>
);
