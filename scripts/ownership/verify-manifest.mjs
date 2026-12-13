#!/usr/bin/env node
// Verify manifest hashes + owner signature. Anyone may run this.
// FAIL-CLOSED (exit 1) on: empty file list, missing signature, wrong
// owner/fingerprint, a listed file missing or changed on disk, a REQUIRED
// ownership file absent from the manifest, any tracked file (git ls-files)
// absent from the manifest (missing-file detection), a stale "unsigned"
// note on a signed manifest, or an invalid signature.
// Usage: node scripts/ownership/verify-manifest.mjs
import { createHash, createPublicKey, verify } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
function normalized(buf){ if(buf.includes(0)) return buf; return Buffer.from(buf.toString('utf8').replace(/\r\n/g,'\n').replace(/\r/g,'\n'),'utf8'); }
const REQUIRED = ['AGENTS.md','AI-NOTICE.md','COPYRIGHT.md','LICENSE',
  'LICENSE-ASSETS','NOTICE','README.md','scripts/apply-watermark.mjs',
  'scripts/ownership/generate-manifest.mjs','scripts/ownership/sign-manifest.mjs',
  'scripts/ownership/verify-manifest.mjs','src/lib/copyright.ts'];
const m = JSON.parse(readFileSync('OWNERSHIP-MANIFEST.json', 'utf8'));
let bad = 0;
if (m.owner !== 'Md. Abir Hossain') { console.log('FAIL owner mismatch:', m.owner); bad++; }
if (m.fingerprint !== 'MAC-AH-2026-0FE938B72DACA833') { console.log('FAIL fingerprint mismatch:', m.fingerprint); bad++; }
const entries = Object.entries(m.files || {});
if (entries.length === 0) { console.log('FAIL manifest has no file hashes (empty).'); bad++; }
for (const f of REQUIRED) {
  if (!(f in (m.files || {}))) { console.log('FAIL required file missing from manifest:', f); bad++; }
}
for (const [f, h] of entries) {
  if (!existsSync(f)) { console.log('FAIL MISSING on disk:', f); bad++; continue; }
  const got = createHash('sha256').update(normalized(readFileSync(f))).digest('hex');
  if (got !== h) { console.log('FAIL CHANGED:', f); bad++; }
}
// Missing-file detection: every tracked file must be listed in the manifest.
try {
  const tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
    .split('\n').filter(Boolean);
  const skip = /(^|\/)(node_modules|dist|build|\.git)\//;
  for (const f of tracked) {
    if (f === 'OWNERSHIP-MANIFEST.json' || skip.test(f)) continue;
    if (!(f in (m.files || {}))) { console.log('FAIL tracked file missing from manifest:', f); bad++; }
  }
} catch { console.log('FAIL could not run git ls-files for missing-file detection — run inside the repo.'); bad++; }
if (m.signature && /unsigned/i.test(m.note || '')) {
  console.log('FAIL stale "unsigned" note on a signed manifest — regenerate + re-sign.'); bad++;
}
if (entries.length > 0) console.log(bad === 0 ? `All ${entries.length} listed files match the manifest; no tracked file is missing from it.` : bad + ' problem(s) found.');
if (!m.signature || !m.publicKeyPem) {
  console.log('FAIL manifest is unsigned. Owner must sign: node scripts/ownership/sign-manifest.mjs <private-key.pem>');
  process.exit(1);
}
const payload = JSON.stringify({ project: m.project, owner: m.owner,
  fingerprint: m.fingerprint, files: m.files });
let ok = false;
try { ok = verify(null, Buffer.from(payload), createPublicKey(m.publicKeyPem), Buffer.from(m.signature, 'base64')); } catch { ok = false; }
console.log(ok ? 'Owner signature VALID.' : 'FAIL owner signature INVALID.');
process.exit(bad === 0 && ok ? 0 : 1);
