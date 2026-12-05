import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        title="Install MineAI World as an App"
        className="flex items-center gap-1.5 rounded-lg border border-sky-500/50 bg-sky-950/90 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-900/90 backdrop-blur-md shadow-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer"
      >
        <Download className="h-3.5 w-3.5 text-sky-300 shrink-0" />
        <span className="hidden sm:inline">Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Install MineAI World on iPhone / iPad"
          className="flex items-center gap-1.5 rounded-lg border border-sky-500/50 bg-sky-950/90 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-900/90 backdrop-blur-md shadow-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <Smartphone className="h-3.5 w-3.5 text-sky-300 shrink-0" />
          <span className="hidden sm:inline">Install App</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
            <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-950 p-5 shadow-2xl text-slate-100">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-display text-base font-bold text-white">
                  Install MineAI World
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-xs leading-relaxed text-slate-300">
                1. Tap the <strong>Share</strong> button in your Safari toolbar.
                <br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-lg border border-slate-700 bg-slate-900 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="pointer-events-none fixed bottom-3 left-3 z-40 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-950/92 px-3 py-1.5 text-[11px] font-medium text-amber-200 shadow-lg backdrop-blur-md">
      <WifiOff className="h-3.5 w-3.5 text-amber-400 shrink-0" />
      <span>Offline Mode — Sandbox & cached assets ready</span>
    </div>
  );
};
