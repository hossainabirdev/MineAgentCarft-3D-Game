#!/usr/bin/env node
// Regenerate OWNERSHIP-MANIFEST.json hashes. Owner-run; no dependencies.
// Usage: node scripts/ownership/generate-manifest.mjs
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
function normalized(buf){ if(buf.includes(0)) return buf; return Buffer.from(buf.toString('utf8').replace(/\r\n/g,'\n').replace(/\r/g,'\n'),'utf8'); }

const MANIFEST = 'OWNERSHIP-MANIFEST.json';
const prev = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : {};
let files = [];
try {
  files = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
    .split('\n').filter(Boolean);
} catch { console.error('git ls-files failed — run inside the repo.'); process.exit(1); }
const skip = /(^|\/)(node_modules|dist|build|\.git)\//;
const hashes = {};
for (const f of files.sort()) {
  if (f === MANIFEST || f.startsWith('scripts/ownership/') || skip.test(f) || !existsSync(f)) continue;
  hashes[f] = createHash('sha256').update(normalized(readFileSync(f))).digest('hex');
}
const manifest = { ...prev, owner: 'Md. Abir Hossain',
  copyright: '(c) 2026 Md. Abir Hossain. All Rights Reserved.', generatedAt: new Date().toISOString(),
  algorithm: 'SHA-256', files: hashes, signature: null,
  note: 'Unsigned until owner runs sign-manifest.mjs. Private key is never committed.' };
writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
console.log(`Wrote ${MANIFEST} with ${Object.keys(hashes).length} file hashes. Now sign it (owner only).`);
