#!/usr/bin/env node
// Regenerate OWNERSHIP-MANIFEST.json hashes. Owner-run; no dependencies.
// Usage: node scripts/ownership/generate-manifest.mjs
// Includes EVERY tracked file (git ls-files) plus the REQUIRED ownership
// files below even if not yet tracked, so AGENTS.md / AI-NOTICE.md /
// COPYRIGHT.md / scripts/apply-watermark.mjs / src/lib/copyright.ts can
// never silently drop out of the manifest. Fails if a required file is
// missing on disk.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
function normalized(buf){ if(buf.includes(0)) return buf; return Buffer.from(buf.toString('utf8').replace(/\r\n/g,'\n').replace(/\r/g,'\n'),'utf8'); }

const MANIFEST = 'OWNERSHIP-MANIFEST.json';
export const REQUIRED = ['AGENTS.md','AI-NOTICE.md','COPYRIGHT.md','LICENSE',
  'LICENSE-ASSETS','NOTICE','README.md','scripts/apply-watermark.mjs',
  'scripts/ownership/generate-manifest.mjs','scripts/ownership/sign-manifest.mjs',
  'scripts/ownership/verify-manifest.mjs','src/lib/copyright.ts'];
const prev = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : {};
let tracked = [];
try {
  tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
    .split('\n').filter(Boolean);
} catch { console.error('git ls-files failed — run inside the repo.'); process.exit(1); }
const missingRequired = REQUIRED.filter(f => !existsSync(f));
if (missingRequired.length) {
  console.error('FAIL required file(s) missing on disk: ' + missingRequired.join(', '));
  process.exit(1);
}
const skip = /(^|\/)(node_modules|dist|build|\.git)\//;
const files = [...new Set([...tracked, ...REQUIRED])].sort();
const hashes = {};
for (const f of files) {
  if (f === MANIFEST || skip.test(f) || !existsSync(f)) continue;
  hashes[f] = createHash('sha256').update(normalized(readFileSync(f))).digest('hex');
}
const manifest = { ...prev, project: 'MineAgentCarft', owner: 'Md. Abir Hossain',
  github: 'hossainabirdev',
  copyright: '(c) 2026 Md. Abir Hossain. All Rights Reserved.',
  license: 'Proprietary — see LICENSE',
  repository: 'https://github.com/hossainabirdev/MineAgentCarft-3D-Game',
  fingerprint: 'MAC-AH-2026-0FE938B72DACA833',
  generatedAt: new Date().toISOString(),
  algorithm: 'SHA-256', files: hashes, signature: null,
  note: 'Unsigned until owner runs sign-manifest.mjs. Private key is never committed.' };
delete manifest.signedAt;
writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
console.log(`Wrote ${MANIFEST} with ${Object.keys(hashes).length} file hashes (incl. all ${REQUIRED.length} required ownership files). Now sign it (owner only).`);
