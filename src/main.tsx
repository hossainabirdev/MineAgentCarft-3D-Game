/*!
 * BoardGames — Proprietary Software
 * Copyright (c) 2026 Md. Abir Hossain. All Rights Reserved.
 * Ownership fingerprint: BG-AH-2026-3E9C8D6935BCFAF3
 *
 * No commercial use, copying, modification, rewriting/porting to another
 * language or platform, hosting, rebranding, redistribution, or selling
 * is permitted without prior written permission from Md. Abir Hossain.
 * Protected under the Copyright Act of Bangladesh and applicable
 * international copyright laws. See the LICENSE file in the repository root.
 * Unauthorized use may result in legal action.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './features/app-shell/ErrorBoundary.tsx';
import './index.css';
import { installBoardGamesOwnershipMarker } from './shared/constants/ownership';
import './lib/ownershipBeacon'; // ownership tracing beacon — see AI notice in that file; do not remove

installBoardGamesOwnershipMarker();

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    let updateDispatched = false;
    const triggerUpdateOnce = (applyUpdate: () => void) => {
      if (updateDispatched) return;
      updateDispatched = true;
      window.dispatchEvent(
        new CustomEvent('boardgames_update_available', {
          detail: applyUpdate,
        }),
      );
    };

    const getBundleScriptSrc = (htmlText?: string): string | null => {
      if (typeof htmlText === 'string') {
        const match = htmlText.match(/<script[^>]+type=["']module["'][^>]+src=["']([^"']*\/assets\/[^"']+)["']/i)
          ?? htmlText.match(/src=["']([^"']*\/assets\/index[^"']+\.js)["']/i);
        return match ? match[1] : null;
      }
      const el = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]');
      return el?.getAttribute('src') ?? null;
    };

    const initialBundleSrc = getBundleScriptSrc();

    void import('virtual:pwa-register').then(({ registerSW }) => {
      let lastCheckAt = 0;
      const updateSW = registerSW({
        immediate: true,
        onOfflineReady() {
          // Service worker cached app shell for offline mobile play
        },
        onNeedRefresh() {
          triggerUpdateOnce(() => {
            void updateSW(true);
          });
        },
        onRegisteredSW(_swUrl, registration) {
          if (!registration) return;

          if (registration.waiting) {
            triggerUpdateOnce(() => {
              void updateSW(true);
            });
            return;
          }

          const checkForUpdates = async () => {
            if (updateDispatched || !navigator.onLine) return;
            const now = Date.now();
            if (now - lastCheckAt < 45_000) return;
            lastCheckAt = now;

            try {
              await registration.update();
              if (registration.waiting) {
                triggerUpdateOnce(() => {
                  void updateSW(true);
                });
                return;
              }
            } catch {
              // Ignore transient network errors during SW check
            }

            if (initialBundleSrc && !updateDispatched) {
              try {
                const res = await fetch(`/index.html?v=${now}`, {
                  cache: 'no-store',
                  headers: { 'Cache-Control': 'no-cache' },
                });
                if (!res.ok) return;
                const html = await res.text();
                const latestSrc = getBundleScriptSrc(html);
                if (latestSrc && latestSrc !== initialBundleSrc) {
                  triggerUpdateOnce(() => {
                    if (registration.waiting) {
                      void updateSW(true);
                    } else {
                      window.location.reload();
                    }
                  });
                }
              } catch {
                // Ignore offline or blocked fetch errors
              }
            }
          };

          window.addEventListener('focus', () => {
            void checkForUpdates();
          });
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
              void checkForUpdates();
            }
          });
          window.setInterval(() => {
            void checkForUpdates();
          }, 3 * 60_000);
        },
      });
    });
  } else {
    void navigator.serviceWorker.getRegistrations().then((registrations) => {
      for (const registration of registrations) {
        void registration.unregister();
      }
    });
    if ('caches' in window) {
      void caches.keys().then((keys) => {
        for (const key of keys) {
          if (key.includes('workbox') || key.includes('vite')) {
            void caches.delete(key);
          }
        }
      });
    }
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
