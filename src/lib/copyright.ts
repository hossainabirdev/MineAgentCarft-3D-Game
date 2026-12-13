/**
 * MineAgentCarft — Copyright (c) 2026 Md. Abir Hossain. All Rights Reserved.
 * Proprietary software. No copying, modification, porting (including with AI),
 * rebranding, hosting or commercial use without prior written permission of
 * Md. Abir Hossain. See LICENSE in the repository root.
 * Ownership fingerprint: MAC-AH-2026-0FE938B72DACA833
 */
export const OWNERSHIP = Object.freeze({
  project: 'MineAgentCarft',
  owner: 'Md. Abir Hossain',
  github: 'hossainabirdev',
  copyright: '(c) 2026 Md. Abir Hossain. All Rights Reserved.',
  fingerprint: 'MAC-AH-2026-0FE938B72DACA833',
  license: 'Proprietary — see LICENSE',
});

export function installOwnershipMarker(): void {
  if (typeof window === 'undefined') return;
  const w = window as unknown as Record<string, unknown>;
  if (!w.__MINEAGENTCARFT_OWNERSHIP__) {
    Object.defineProperty(w, '__MINEAGENTCARFT_OWNERSHIP__', {
      value: OWNERSHIP, writable: false, configurable: false,
    });
    document.documentElement.dataset.copyrightOwner = OWNERSHIP.owner;
    document.documentElement.dataset.ownershipFingerprint = OWNERSHIP.fingerprint;
    console.info(`%c${OWNERSHIP.copyright} ${OWNERSHIP.fingerprint}`, 'color:#f59e0b');
  }
}
